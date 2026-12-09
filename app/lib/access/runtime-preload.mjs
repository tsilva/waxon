import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { validateClerkSession, clerkRequestAllowed } from '../../lib/vault-clerk.mjs';
/** Inherited by the opt-in Next workers; no service credentials enter this process. */
const dbMarker = 'waxon_database_public_placeholder';
function session() {
  try {
    if (process.env.WAXON_CLERK_TRANSPORT !== undefined) validateClerkSession();
    const p = ['HTTP_PROXY','HTTPS_PROXY'].map(k=>new URL(process.env[k]));
    const d = new URL(process.env.WAXON_DATABASE_BASE_URL);
    if (process.env.WAXON_DATABASE_TRANSPORT !== 'agent-vault' || process.env.WAXON_DATABASE_CONNECTION !== dbMarker
        || process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED
        || (process.env.CLERK_SECRET_KEY && process.env.WAXON_CLERK_TRANSPORT !== 'agent-vault')
        || process.env.R2_SECRET_ACCESS_KEY || process.env.STRIPE_TEST_SECRET_KEY || process.env.STRIPE_SECRET_KEY || process.env.JOB_DISPATCH_SECRET || process.env.SENTRY_AUTH_TOKEN || process.env.WAXON_LOCAL_VAULT !== '1'
        || process.env.NODE_ENV !== 'development' || process.env.VERCEL || process.env.VERCEL_ENV
        || process.env.NO_PROXY || process.env.no_proxy || process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0'
        || process.env.NODE_USE_ENV_PROXY !== '1' || p[0].href !== p[1].href
        || p.some(x=>x.protocol!=='http:'||x.host!=='127.0.0.1:8283'||!x.password)
        || ['http_proxy','https_proxy'].some(k=>process.env[k]&&new URL(process.env[k]).href!==p[0].href)
        || d.protocol!=='http:'||d.hostname!=='127.0.0.1'||!d.port||d.pathname!=='/'||d.search||d.hash||d.username||d.password) throw new Error();
    return d;
  } catch { throw new Error('Expected the reviewed local application Vault session'); }
}
const database = session();
const original = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  session();
  const target = new URL(typeof input==='string'||input instanceof URL ? input : input.url);
  const method = (init?.method ?? input.method ?? 'GET').toUpperCase();
  const headers = new Headers(init?.headers ?? input.headers);
  const db = target.origin === database.origin && method==='POST'
    && ['/v1/db/open','/v1/db/query','/v1/db/close'].includes(target.pathname)
    && headers.get('Reshoot-Database-Connection')===dbMarker;
  const clerk = process.env.WAXON_CLERK_TRANSPORT === 'agent-vault' && clerkRequestAllowed(target, method, headers);
  if ((!db&&!clerk)||(!clerk&&target.search)||target.hash||target.username||target.password||headers.has('cookie')||headers.has('x-api-key')) throw new Error('Request is outside the reviewed local services');
  try {
    const response=await original(target,{...init,method,headers,redirect:'error'});
    if(!response.ok){
      if(clerk){
        const value = await response.json().catch(()=>null);
        const error = value?.errors?.[0];
        if(['relay_upstream','relay_denied','relay_internal'].includes(error?.code)) {
          const status = error.meta?.status;
          return Response.json({errors:[{code:error.code,message:'Clerk service failed; details withheld',
            meta:Number.isInteger(status)&&status>=400&&status<=599?{status}:{}}]}, {status:response.status});
        }
      } else await response.body?.cancel();
      return Response.json({ok:false,reason:'Service request failed; details withheld'},{status:response.status});
    }
    return response;
  }catch{throw new Error('Service connection failed; details withheld');}
};

// Keep Next's generated type declarations in this launch's isolated output.
const root = fileURLToPath(new URL('../../../', import.meta.url));
const nextEnv = resolve(root, 'next-env.d.ts');
const generated = resolve(root, process.env.NEXT_DEV_OUTPUT_DIR, 'next-env.vault.d.ts');
const writeFile = fsPromises.writeFile.bind(fsPromises);
fsPromises.writeFile = async (file, ...args) => {
  const name = file instanceof URL ? fileURLToPath(file) : String(file);
  if (resolve(name) === nextEnv) {
    await fsPromises.mkdir(resolve(root, process.env.NEXT_DEV_OUTPUT_DIR), { recursive: true });
    return writeFile(generated, ...args);
  }
  return writeFile(file, ...args);
};
fs.promises.writeFile = fsPromises.writeFile;
syncBuiltinESMExports();

// Workflow's SWC prewarm must use the same owned cache as the Next workers.
const require = createRequire(new URL('../../../package.json', import.meta.url));
const swc = createRequire(require.resolve('workflow/next'))('@swc/core');
const transformSync = swc.transformSync;
swc.transformSync = (source, options) => {
  if (options?.jsc?.experimental?.cacheRoot === resolve(root, '.swc')) {
    options = { ...options, jsc: { ...options.jsc, experimental: {
      ...options.jsc.experimental,
      cacheRoot: resolve(root, process.env.NEXT_DEV_OUTPUT_DIR, '.swc'),
    } } };
  }
  return transformSync(source, options);
};
