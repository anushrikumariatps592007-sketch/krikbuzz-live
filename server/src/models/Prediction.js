import mongoose from 'mongoose'

export const buckets=['0-5','6-10','11+']
const positive={type:Number,required:true,min:1,validate:Number.isSafeInteger}
const schema=new mongoose.Schema({
  matchId:{type:String,required:true}, cycle:positive,
  innings:{...positive,max:2}, over:{...positive,max:20},
  userId:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},
  bucket:{type:String,enum:buckets,required:true},
  state:{type:String,enum:['pending','settled','void'],default:'pending'},
  actual:{type:Number,min:0},points:{type:Number,enum:[0,3,10]},
  settledAt:Date, settledSeq:{...positive,required:false}, createdAt:{type:Date,default:Date.now}
},{strict:'throw',versionKey:false})
schema.index({matchId:1,cycle:1,innings:1,over:1,userId:1},{unique:true})
schema.index({matchId:1,cycle:1,state:1})
schema.index({matchId:1,userId:1,_id:-1})
export const Prediction=mongoose.model('Prediction',schema)
