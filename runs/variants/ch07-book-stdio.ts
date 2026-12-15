// Chapter 7's experiments: the same server with book_bike's callback replaced, to see what a client does.
// Run only for runs/ch07-ask-again.txt and runs/ch07-no-check-wire.txt; src/server.ts keeps the real book_bike.
// Here book_bike answers every call, retries included, with the form, and never checks the client's
// elicitation capability.
import { inputRequired } from '@modelcontextprotocol/server'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { z } from 'zod'
import { makeServer, openShop } from '../../src/server.ts'

const BookingForm = z.object({
  height_cm: z.number().int().min(100).max(220).describe('The rider\'s height in centimeters'),
  accept_deposit: z.boolean().describe('I agree to the 120-dollar deposit, held on my card at pickup'),
})
const form = ({ bike_id, day, name }: { bike_id: string; day: string; name: string }) => inputRequired({
  inputRequests: {
    booking: inputRequired.elicit({
      message: `Book ${bike_id} on ${day} for ${name}? The shop needs the rider's height and agreement to the deposit.`,
      requestedSchema: BookingForm,
    }),
  },
})

const shop = openShop()
serveStdio(() => {
  const server = makeServer(shop)
  const tools = (server as unknown as { _registeredTools: Record<string, { update(u: { callback: unknown }): void }> })._registeredTools
  tools.book_bike.update({ callback: async (args: { bike_id: string; day: string; name: string }) => form(args) })
  return server
})
console.error('bikeshop: serving on stdio, book_bike always asking')
