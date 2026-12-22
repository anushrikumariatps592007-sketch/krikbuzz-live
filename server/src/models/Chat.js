import mongoose from 'mongoose'
const {Schema,model}=mongoose
const message=new Schema({
  matchId:String,number:Number,userId:Schema.Types.ObjectId,name:String,text:String,
  requestId:String,at:Date
},{versionKey:false})
message.index({matchId:1,number:1},{unique:true})
message.index({matchId:1,userId:1,requestId:1},{unique:true})
export const Chat=model('Chat',message)
export const ChatHead=model('ChatHead',new Schema({_id:String,number:Number}))
export const Quota=model('ChatQuota',new Schema({_id:String,times:[Date],expires:{type:Date,expires:0}}))
export const initChat=()=>Promise.all([Chat,ChatHead,Quota].map(m=>m.init()))
