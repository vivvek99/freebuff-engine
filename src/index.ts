import { createServer } from './api/server'

const PORT = Number(process.env.PORT ?? 3000)

const app = createServer()
app.listen(PORT, () => {
  console.log(`freebuff-engine listening on :${PORT}`)
})
