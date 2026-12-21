import mongoose from 'mongoose'

const schema = new mongoose.Schema({
  email: {type:String, required:true, unique:true, lowercase:true, trim:true, maxlength:254},
  name: {type:String, required:true, trim:true, maxlength:60},
  passwordHash: {type:String, required:true, select:false},
  role: {type:String, enum:['fan','admin'], default:'fan', required:true},
  active: {type:Boolean, default:true},
  tokenVersion: {type:Number, default:0}
}, { timestamps:true, strict:'throw' })

export const User = mongoose.model('User',schema)
export function publicUser({id,name,email,role}) {
  return {id,name,email,role}
}
