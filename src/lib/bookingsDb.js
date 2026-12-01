import pool from "./staffDb";

// Same database connection and the same staff login check that your other
// staff API routes (menu, packages, categories) already use.
export { pool };
export { requireStaff } from "./auth";