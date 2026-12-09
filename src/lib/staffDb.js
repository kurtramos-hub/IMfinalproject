import { Pool, neonConfig } from "@neondatabase/serverless";
import ws from "ws";

// Connect over port 443 (WebSocket) instead of port 5432, which this network blocks.
neonConfig.webSocketConstructor = ws;

const globalForPg = globalThis;

const pool =
  globalForPg.staffPgPool ||
  new Pool({
    connectionString: process.env.DATABASE_URL,
  });

if (process.env.NODE_ENV !== "production") globalForPg.staffPgPool = pool;

export default pool;