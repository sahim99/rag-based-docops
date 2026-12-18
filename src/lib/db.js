import { neon } from '@neondatabase/serverless';
let instance;
export function db(){if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL is not configured');return instance??=neon(process.env.DATABASE_URL);}
export async function scoped(owner,build){const sql=db();const queries=build(sql);const result=await sql.transaction([sql`SELECT set_config('docops.user_id',${owner},true)`,...queries]);return result.slice(1)}
export async function limited(scope,limit,windowMinutes=60){
 const sql=db();const period=windowMinutes*60;
 const rows=await sql`INSERT INTO docops_rate_limits(scope,window_start,count)
 VALUES (${scope}, to_timestamp(floor(extract(epoch FROM now())/${period})*${period}),1)
 ON CONFLICT(scope,window_start) DO UPDATE SET count=docops_rate_limits.count+1 RETURNING count`;
 return rows[0].count<=limit;
}
