import { createApp } from '../backend/src/app.js'

// Reused across warm Vercel Serverless Function invocations — never calls app.listen()
const app = createApp()

export default app
