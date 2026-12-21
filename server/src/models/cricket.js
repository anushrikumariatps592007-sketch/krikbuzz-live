import mongoose from 'mongoose'
const {Schema,model}=mongoose
const count={type:Number,min:0,required:true,validate:Number.isSafeInteger}
const positive={...count,min:1}
const str={type:String,required:true}
const flag={type:Boolean,required:true}
const scope={matchId:str,cycle:positive}
const key={...scope,innings:{...positive,max:2}}
const options={versionKey:false,strict:'throw'}
const line=fields=>new Schema(fields,{...options,_id:false})

export const Match=model('Match',new Schema({
  _id:str,cycle:positive,innings:{...positive,max:2},head:count,dueAt:{type:Date,required:true},
  lastBallAt:Date,gateVersion:{...count,default:0}
},options))

const cycleSchema=new Schema({
  ...scope,seed:{...str,select:false},firstBat:str,oversLimit:{...positive,max:20},
  startSeq:positive,endSeq:Number,status:{...str,enum:['live','complete']},
  teams:[line({id:str,name:str,players:[String]})],
  result:line({winner:String,margin:count,unit:{...str,enum:['runs','wickets','tie']}})
},options)
cycleSchema.index({matchId:1,cycle:1},{unique:true})
export const MatchCycle=model('MatchCycle',cycleSchema)

const inningsSchema=new Schema({
  ...key,batting:str,bowling:str,target:Number,limit:positive,
  runs:count,wickets:{...count,max:10},legal:count,extras:count,wides:count,noBalls:count,
  striker:count,partner:count,next:count,bowler:count,freeHit:flag,closed:flag,
  batters:[line({name:str,runs:count,faced:count,fours:count,sixes:count,out:flag})],
  bowlers:[line({name:str,legal:count,conceded:count,wickets:count,attempts:count})]
},options)
inningsSchema.index({matchId:1,cycle:1,innings:1},{unique:true})
export const Innings=model('Innings',inningsSchema)

const ballSchema=new Schema({
  ...key,seq:positive,at:{type:Date,required:true},over:positive,delivery:{...positive,max:6},
  striker:str,nonStriker:str,bowler:str,bat:count,extras:count,total:count,
  legal:flag,freeHit:flag,dismissal:{type:String,enum:['caught','bowled',null]},
  extraType:{...str,enum:['none','wide','noBall']},
  score:line({runs:count,wickets:count,legal:count}),endsInnings:flag,endsCycle:flag
},options)
ballSchema.index({matchId:1,seq:1},{unique:true})
ballSchema.index({matchId:1,cycle:1,innings:1,over:1,seq:1})
export const Ball=model('Ball',ballSchema)
