// The server over stdio: the client starts this process and speaks JSON-RPC on its stdin and stdout.
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { makeServer, openShop } from './server.ts'

const shop = openShop()
serveStdio(() => makeServer(shop))
console.error('bikeshop: serving on stdio')
