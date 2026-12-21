import { neon } from "@neondatabase/serverless"
import { drizzle } from "drizzle-orm/neon-http"
import * as schema from "./schema"

// neon() throws without a connection string, and `next build` imports this module
// with none set. The placeholder lets the build pass; queries then fail clearly.
const client = neon(process.env.POSTGRES_URL ?? "postgresql://unset:unset@unset.invalid/unset")

export const db = drizzle(client, { schema })
