import 'dotenv/config'
import mongoose from 'mongoose'
import {User} from './models/User.js'
import {signup,hashPassword} from './services/auth.js'

try {
  const input = signup.safeParse({name:'Match Admin',email:process.env.ADMIN_EMAIL,password:process.env.ADMIN_PASSWORD})
  if (!input.success || input.data.password.length < 16) throw Error()
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27027/krikbuzz',{serverSelectionTimeoutMS:5000})
  await User.init()
  await User.create({name:input.data.name,email:input.data.email,role:'admin',passwordHash:await hashPassword(input.data.password)})
  console.log('Admin created. Clear provisioning credentials now.')
} catch {
  console.error('Admin creation failed. Check unique email, database and password (16+ characters).')
  process.exitCode=1
} finally {
  await mongoose.disconnect()
}
