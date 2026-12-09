import { sql } from "drizzle-orm";
import { getV2Db } from "@/app/db/v2/client";
export async function GET() {
 if(process.env.WAXON_LOCAL_VAULT!=="1"||process.env.NODE_ENV!=="development"||process.env.VERCEL)return Response.json({error:"Not found"},{status:404});
 try {await getV2Db().execute(sql`select 1`);return Response.json({ok:true,isolated_database:true,credential_mode:"public-placeholder",ai_enabled:false,realtime_enabled:false});}
 catch{return Response.json({ok:false,reason:"Local database check failed; details withheld"},{status:503});}
}
