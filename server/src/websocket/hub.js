import {WebSocket,WebSocketServer} from 'ws'
import {setTimeout as sleep} from 'node:timers/promises'
import {STATUS_CODES} from 'node:http'
import {Ball,Match} from '../models/cricket.js'
import {rankings,closesOver} from '../services/predictions.js'
import {ballView} from '../routes/matches.js'

const committedHead = async id => (await Match.findById(id,'head').readConcern('majority').lean())?.head
const history = (matchId,from,to) => Ball.find({matchId,seq:{$gte:from,$lte:to}},'-_id')
  .sort({seq:1}).limit(250).readConcern('majority').lean()

function reject(socket,status) {
  socket.end('HTTP/1.1 '+status+' '+STATUS_CODES[status]+'\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
}

// One writer per connection. A page read can overlap notifications, but
// neither source can advance next until that exact sequence is enqueued.
export class OrderedFeed {
  constructor(ws,id,since,readPage=history) {
    this.ws=ws
    this.id=id
    this.next=since+1
    this.target=since
    this.pending=new Map()
    this.readPage=readPage
    this.busy=false
    this.ready=false
    this.synced=false
  }

  offer(seq,frame) {
    if(seq<this.next || this.ws.readyState!==WebSocket.OPEN) return
    this.target=Math.max(seq,this.target)
    if(frame) this.pending.set(seq,frame)
    if(this.pending.size>1000 || this.ws.bufferedAmount>2097152) {
      this.ws.close(1013,'Slow connection')
      return
    }
    if(this.ready && !this.busy) void this.drain()
  }

  sync() {
    if(this.ws.readyState===WebSocket.OPEN) {
      this.ws.send(JSON.stringify({type:'sync',matchId:this.id,head:this.next-1,phase:'live'}))
    }
  }

  async begin() {
    const fence=await committedHead(this.id)
    if(fence==null || fence<this.next-1) throw Error('Invalid head')
    this.target=Math.max(this.target,fence)
    this.ready=true
    await this.drain()
  }

  async drain() {
    this.busy=true
    const ws=this.ws
    try {
      while(this.next<=this.target && ws.readyState===WebSocket.OPEN) {
        if(!this.pending.has(this.next)) {
          const rows=await this.readPage(this.id,this.next,this.target)
          if(!rows.length || rows[0].seq!==this.next) throw Error('Missing history')
          for(const row of rows) {
            if(row.matchId!==this.id) throw Error('Wrong match')
            if(!this.pending.has(row.seq)) this.pending.set(row.seq,JSON.stringify(ballView(row)))
          }
        }
        const started=Date.now()
        while(ws.bufferedAmount>524288 && ws.readyState===WebSocket.OPEN) {
          if(ws.bufferedAmount>2097152 || Date.now()-started>10000) {
            ws.close(1013,'Slow connection')
            return
          }
          await sleep(20)
        }
        if(ws.readyState!==WebSocket.OPEN) return
        ws.send(this.pending.get(this.next))
        this.pending.delete(this.next++)
      }
      // No await between the final queue check, sync marker and idle handoff.
      if(!this.synced) {
        this.synced=true
        this.sync()
      }
    } catch {
      ws.close(1011,'Replay interrupted')
    } finally {
      this.busy=false
    }
  }
}

export function attachHub(server,config,{heartbeatMs=10000,repairMs=400,readPage=history}={}) {
  const wss=new WebSocketServer({noServer:true,maxPayload:1024,perMessageDeflate:false})
  const rooms=new Map()
  const attempts=new Map()
  const upgrading=new Set()
  let closing=false

  async function upgrade(req,socket,head) {
    socket.on('error',()=>socket.destroy())
    upgrading.add(socket)
    const deadline=setTimeout(()=>socket.destroy(),5000)
    try {
      const url=new URL(req.url,'http://localhost')
      if(url.pathname!=='/ws') return reject(socket,404)
      if(req.headers.origin && req.headers.origin!==config.origin) return reject(socket,403)
      const q=url.searchParams
      const id=q.get('matchId')
      const cursor=q.get('since')??'0'
      if(!id || !/^[a-z0-9-]{1,64}$/.test(id) || q.getAll('matchId').length!==1 ||
        q.getAll('since').length>1 || !/^\d+$/.test(cursor) || !Number.isSafeInteger(+cursor) ||
        [...q.keys()].some(k=>!['matchId','since'].includes(k))) return reject(socket,400)
      const ip=socket.remoteAddress
      const recent=(attempts.get(ip)||[]).filter(t=>Date.now()-t<60000)
      if(recent.length>=150 || wss.clients.size+upgrading.size>500) return reject(socket,429)
      attempts.set(ip,[...recent,Date.now()])
      const high=await committedHead(id)
      if(high==null) return reject(socket,404)
      if(+cursor>high) return reject(socket,409)
      if(closing || socket.destroyed) return socket.destroy()
      wss.handleUpgrade(req,socket,head,ws=>{
        const room=rooms.get(id)||new Set()
        rooms.set(id,room)
        const feed=new OrderedFeed(ws,id,+cursor,readPage)
        room.add(feed)
        feed.alive=true
        ws.on('pong',()=>{feed.alive=true})
        ws.on('message',()=>ws.close(1008,'Receive only'))
        ws.on('error',()=>ws.terminate())
        ws.once('close',()=>{
          room.delete(feed)
          feed.pending.clear()
          if(!room.size) rooms.delete(id)
        })
        void feed.begin().catch(()=>ws.close(1011,'Snapshot failed'))
      })
    } catch {
      if(!socket.destroyed) reject(socket,503)
    } finally {
      clearTimeout(deadline)
      upgrading.delete(socket)
    }
  }
  server.on('upgrade',upgrade)

  // Only committed records may enter here. A Redis subscriber can use this
  // same interface later. Serialize once, including for the publishing node.
  function publish(ball) {
    const room=rooms.get(ball.matchId)
    if(!room || !Number.isSafeInteger(ball.seq) || ball.seq<1) return
    const frame=JSON.stringify(ballView(ball))
    for(const feed of room) feed.offer(ball.seq,frame)
    if(closesOver(ball)) void sendRanks(room,ball).catch(()=>{
      for(const feed of room) feed.ws.close(1011,'Refresh standings')
    })
  }

  async function sendRanks(room,{matchId,cycle,seq,endsCycle}){
    const board=await rankings(matchId,cycle)
    if(board.version!==seq && !endsCycle) return
    const frame=JSON.stringify({type:'leaderboard',matchId,...board})
    for(const {ws,synced} of room){
      if(!synced || ws.readyState!==WebSocket.OPEN) continue
      if(ws.bufferedAmount>524288) ws.close(1013,'Slow connection')
      else ws.send(frame)
    }
  }

  const heartbeat=setInterval(()=>{
    for(const [ip,times] of attempts) if(Date.now()-times.at(-1)>=60000) attempts.delete(ip)
    for(const room of rooms.values()) for(const feed of room) {
      if(!feed.alive) {feed.ws.terminate(); continue}
      feed.alive=false
      feed.ws.ping()
      if(feed.synced && !feed.busy) feed.sync()
    }
  },heartbeatMs)

  // Detect even a lost final notification. Fetch missing live rows once
  // per room, while new/replaying sessions use their own bounded cursor.
  let checking=false
  const repair=setInterval(async()=>{
    if(checking || !rooms.size) return
    checking=true
    try {
      for(const [id,room] of rooms) {
        const high=await committedHead(id)
        const waiting=[...room].filter(f=>f.synced && !f.busy && f.next<=high)
        if(!waiting.length) continue
        const from=Math.min(...waiting.map(f=>f.next))
        const rows=await history(id,from,high)
        for(const row of rows) publish(row)
        for(const feed of waiting) feed.offer(high)
      }
    } catch {
      for(const room of rooms.values()) for(const feed of room) feed.ws.close(1011,'Storage unavailable')
    } finally {checking=false}
  },repairMs)

  async function close() {
    closing=true
    clearInterval(heartbeat)
    clearInterval(repair)
    for(const socket of upgrading) socket.destroy()
    for(const ws of wss.clients) ws.close(1001,'Server restarting')
    const force=setTimeout(()=>{for(const ws of wss.clients) ws.terminate()},1500)
    await new Promise(resolve=>wss.close(resolve))
    clearTimeout(force)
    server.off('upgrade',upgrade)
  }
  function publishChat(matchId,message){sendRoom(matchId,{type:'chat',matchId,message})}
  function publishCommentary(matchId,line){sendRoom(matchId,{type:'commentary',matchId,line})}
  function sendRoom(matchId,event){
    const frame=JSON.stringify(event)
    for(const {ws,synced} of rooms.get(matchId)||[]){
      if(!synced||ws.readyState!==WebSocket.OPEN)continue
      if(ws.bufferedAmount>524288)ws.close(1013,'Slow connection')
      else ws.send(frame)
    }
  }
  return {publish,publishChat,publishCommentary,close}
}
