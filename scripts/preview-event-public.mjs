/** Local-only persistent preview. Does not load .env, configure AWS or contact a payment provider. */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

const siteRoot = fileURLToPath(new URL('..', import.meta.url));
const entryPath = '/__event-public-preview.tsx';
const authId = '\0faith-events-preview-auth';
const amplifyId = '\0faith-events-preview-amplify';

const fakeAuth = `
const STORAGE = 'faithhubs:events-local-preview:buyer:v1';
const TOKEN = 'local-buyer-preview';
function subject(address){if(address==='buyer@example.test')return 'buyer-preview';let a=2166136261,b=2246822507;for(const c of address){a=Math.imul(a^c.charCodeAt(0),16777619);b=Math.imul(b^c.charCodeAt(0),3266489909);}return 'buyer-preview-'+(a>>>0).toString(16).padStart(8,'0')+(b>>>0).toString(16).padStart(8,'0');}
function encoded(value){return btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(value)))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');}
const initial = () => ({signedIn:true, user:{id:'buyer-preview',email:'buyer@example.test',name:'Responsável demonstração'}, pending:null});
let memory = initial();
function read(){try{const raw=localStorage.getItem(STORAGE);if(raw){const state=JSON.parse(raw);if(typeof state.signedIn==='boolean'&&typeof state.user?.id==='string'&&state.user.id.startsWith('buyer-preview'))memory=state;}else localStorage.setItem(STORAGE,JSON.stringify(memory));}catch{}return memory;}
function save(state){memory=state;try{localStorage.setItem(STORAGE,JSON.stringify(state));}catch{}return state;}
function email(value){const normalized=String(value||'').trim().toLowerCase();if(!/^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/.test(normalized))throw Error('Use um e-mail fictício válido para a demonstração.');return normalized;}
function code(value){if(String(value||'').trim()!=='123456')throw Error('Nesta simulação, utilize o código 123456. Nenhum e-mail é enviado.');}
function signed(){const state=read();if(!state.signedIn)throw Error('Entre na conta de demonstração.');return state;}
export async function fetchAuthSession(){const state=read();if(!state.signedIn)return {};const payload={sub:subject(state.user.email),email:state.user.email,name:state.user.name,email_verified:true};const token={toString:()=>TOKEN+'.'+encoded(payload),payload};return {tokens:{idToken:token,accessToken:token}};}
export async function getCurrentUser(){const state=signed();return {userId:subject(state.user.email),username:subject(state.user.email),signInDetails:{loginId:state.user.email}};}
export async function fetchUserAttributes(){const state=signed();return {sub:subject(state.user.email),email:state.user.email,name:state.user.name,email_verified:'true'};}
export async function signIn({username,password}){const address=email(username);if(String(password||'').length<8)throw Error('Use uma senha fictícia com pelo menos 8 caracteres.');const state=read();if(state.pending?.email===address&&!state.pending.verified)return {isSignedIn:false,nextStep:{signInStep:'CONFIRM_SIGN_UP'}};save({...state,signedIn:true,user:{id:subject(address),email:address,name:state.pending?.email===address?state.pending.name:state.user.email===address?state.user.name:address==='buyer@example.test'?'Responsável demonstração':address.split('@')[0].replace(/[._-]/g,' ')},pending:null});return {isSignedIn:true,nextStep:{signInStep:'DONE'}};}
export async function signUp({username,password,options}){const address=email(username);if(String(password||'').length<8)throw Error('Use apenas uma senha fictícia com pelo menos 8 caracteres.');if(!/^\\+[1-9]\\d{6,14}$/.test(String(options?.userAttributes?.phone_number||'')))throw Error('Informe um celular fictício válido com DDD ou código do país.');const state=read();save({...state,signedIn:false,pending:{email:address,name:String(options?.userAttributes?.name||'Visitante demonstração').trim(),verified:false}});return {isSignUpComplete:false,nextStep:{signUpStep:'CONFIRM_SIGN_UP',codeDeliveryDetails:{deliveryMedium:'EMAIL',destination:address}}};}
export async function confirmSignUp({username,confirmationCode}){code(confirmationCode);const state=read(),address=email(username);save({...state,pending:{email:address,name:state.pending?.name||'Visitante demonstração',verified:true}});return {isSignUpComplete:true,nextStep:{signUpStep:'DONE'}};}
export async function confirmSignIn({challengeResponse}){if(!String(challengeResponse||'').trim())throw Error('Informe a confirmação de demonstração.');save({...read(),signedIn:true});return {isSignedIn:true,nextStep:{signInStep:'DONE'}};}
export async function resendSignUpCode({username}){return {deliveryMedium:'EMAIL',destination:email(username)};}
export async function resetPassword({username}){email(username);return {isPasswordReset:false,nextStep:{resetPasswordStep:'CONFIRM_RESET_PASSWORD_WITH_CODE'}};}
export async function confirmResetPassword({username,confirmationCode,newPassword}){email(username);code(confirmationCode);if(String(newPassword||'').length<8)throw Error('Use uma senha fictícia com pelo menos 8 caracteres.');return {};}
export async function signOut(){save({...read(),signedIn:false});}
`;

function entrySource(apiOrigin) {
  const api = new URL(apiOrigin);
  return `
import React from 'react';
import {createRoot} from 'react-dom/client';
import {fetchAuthSession} from 'aws-amplify/auth';
import {PublicEventPage} from '/src/pages/PublicEventPage.tsx';
import '/src/index.css';
const apiOrigin=${JSON.stringify(api.origin)};
const apiBase=${JSON.stringify(apiOrigin)};
const allowed=url=>{try{const u=new URL(String(url),location.href);return [location.origin,apiOrigin].includes(u.origin);}catch{return false;}};
const nativeFetch=window.fetch.bind(window);
window.fetch=(input,init)=>{const url=input instanceof Request?input.url:String(input);if(!allowed(url))return Promise.reject(Error('A prévia local bloqueou uma conexão externa.'));return nativeFetch(input,init);};
const nativeOpen=window.open.bind(window);
window.open=(url,target,features)=>{if(url&&!allowed(url))return null;return nativeOpen(url,target,features);};
document.addEventListener('click',event=>{const anchor=event.target.closest?.('a[href]');if(anchor&&!allowed(anchor.href)){event.preventDefault();document.getElementById('preview-external-note').hidden=false;}},true);
const route=location.pathname.match(/^\\/e\\/([a-z0-9-]+)\\/([a-z0-9-]+)\\/?$/);
const church=route?.[1]||'igreja-preview',event=route?.[2]||'encontro-preview';
function Preview(){const [notice,setNotice]=React.useState(''),[busy,setBusy]=React.useState(false);async function confirm(){setBusy(true);setNotice('');try{const session=await fetchAuthSession(),token=session.tokens?.idToken?.toString();if(!token)throw Error('Entre na conta de demonstração para simular o pagamento.');const response=await fetch(apiBase+'/__preview/confirm-latest-payment',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:'{}'});const result=await response.json();if(!response.ok)throw Error(result.message||'Não há Pix pendente para confirmar.');setNotice('Pagamento simulado confirmado. Atualize o pedido ou aguarde a atualização automática.');}catch(error){setNotice(error.message||'Não foi possível simular o pagamento.');}finally{setBusy(false);}}return <><aside className="preview-note" role="note"><div><strong>SIMULAÇÃO LOCAL · sem cobrança real</strong><a href={apiOrigin}>← Voltar ao Studio</a></div><details><summary>Como testar esta demonstração</summary><p>A conta de demonstração já está conectada. Use somente dados fictícios. Para testar cadastro ou recuperação, o código é <strong>123456</strong>; nenhum e-mail é enviado e nenhuma senha é armazenada.</p><p>As compras e publicações usam os mesmos dados locais do Studio. A mídia ilustrativa é servida localmente; vídeos e links externos são bloqueados nesta prévia.</p><button type="button" onClick={confirm} disabled={busy}>{busy?'Confirmando…':'Confirmar último Pix simulado'}</button><p role="status">{notice}</p></details><p id="preview-external-note" hidden>Este link é externo e foi bloqueado para manter a simulação local.</p></aside><PublicEventPage churchSlug={church} eventSlug={event}/></>;}
createRoot(document.getElementById('root')).render(<Preview/>);
`;
}

const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><meta name="robots" content="noindex,nofollow"/><title>Simulação local · Eventos Faith Hubs</title><style>
.preview-note{position:sticky;top:0;z-index:1000;border-bottom:1px solid #d9bf6c;background:#fff6d8;color:#523d12;padding:12px 24px;font:14px/1.5 system-ui,sans-serif}.preview-note>div{max-width:1140px;margin:auto;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}.preview-note strong{font-weight:750}.preview-note a{font-weight:650;color:#523d12;text-decoration:underline;text-underline-offset:3px}.preview-note details,.preview-note>p{max-width:1140px;margin:8px auto 0}.preview-note summary{cursor:pointer;font-size:12px}.preview-note p{font:13px/1.5 system-ui,sans-serif;color:#523d12;margin:8px 0}.preview-note button{font:600 13px system-ui,sans-serif;padding:8px 12px;border:1px solid #b09239;border-radius:8px;background:#fff;color:#523d12;cursor:pointer}.preview-note [hidden]{display:none}@media(max-width:520px){.preview-note{padding:10px 18px;font-size:12px}.preview-note>div{gap:5px}}
</style></head><body><div id="root"></div><script type="module" src="${entryPath}"></script></body></html>`;

export async function startPublicEventPreview({ port = 5206, apiOrigin = 'http://127.0.0.1:5203/api' } = {}) {
  const api = new URL(apiOrigin);
  if (api.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(api.hostname) || api.username || api.password || api.hash || api.search) throw Error('A prévia só aceita API HTTP em localhost.');
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Porta local inválida.');
  const base = api.href.replace(/\/$/, '');
  const csp = `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self' ${api.origin} ws://127.0.0.1:* ws://localhost:*; img-src 'self' ${api.origin} data: blob:; font-src 'self' data:; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self' ${api.origin}`;
  const server = await createServer({
    root: siteRoot, configFile: false, envFile: false, appType: 'custom', cacheDir: path.join(siteRoot, `node_modules/.vite-events-public-preview-${port || 'auto'}`),
    define: { 'import.meta.env.VITE_EVENTS_API_URL': JSON.stringify(base), 'import.meta.env.VITE_API_URL': JSON.stringify(base) },
    plugins: [{
      name: 'faith-events-local-preview', enforce: 'pre',
      resolveId(id) { if (id === entryPath) return id; if (id === 'aws-amplify/auth') return authId; if (id === 'aws-amplify') return amplifyId; },
      load(id) { if (id === entryPath) return entrySource(base); if (id === authId) return fakeAuth; if (id === amplifyId) return 'export const Amplify={configure(){return {}}};'; },
      transform(code, id) {
        const filename = id.split('?')[0];
        if (filename === path.join(siteRoot, 'src/index.css')) return code.replace(/@import\s+url\(['"]?https?:\/\/[^)]+\);?/g, '');
        // Preview-only rendering override: validators/documents retain their real HTTPS contract.
        // Only the reserved fictitious media hostname is translated to the shared localhost fixture.
        if ([path.join(siteRoot, 'src/pages/PublicEventPage.tsx'), path.join(siteRoot, 'src/event-commerce/EventHeroCarousel.tsx')].includes(filename)) {
          const helper = `\nfunction __previewImage(value: string | undefined) { if (!value) return value; try { const url=new URL(value); if(url.origin==='https://preview-media.faithhubs.test') return ${JSON.stringify(base)}+'/demo-media'+url.pathname; } catch {} return value; }\n`;
          return code.replace(/src=\{([^{}]+)\}/g, 'src={__previewImage($1)}') + helper;
        }
      },
      configureServer(vite) {
        vite.middlewares.use(async (request, response, next) => {
          response.setHeader('Content-Security-Policy', csp);
          response.setHeader('X-Content-Type-Options', 'nosniff');
          response.setHeader('Referrer-Policy', 'no-referrer');
          const url = new URL(request.url || '/', 'http://127.0.0.1');
          if (url.pathname === '/favicon.ico') { response.writeHead(204); response.end(); return; }
          if (url.pathname === '/') { response.writeHead(302, { Location: '/e/igreja-preview/encontro-preview', 'Cache-Control': 'no-store' }); response.end(); return; }
          if (!/^\/e\/[a-z0-9-]+\/[a-z0-9-]+\/?$/.test(url.pathname)) { next(); return; }
          try { const body = await vite.transformIndexHtml(url.pathname, html); response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); response.end(body); }
          catch (error) { next(error); }
        });
      },
    }, react()],
    optimizeDeps: { noDiscovery: true, include: ['react', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-dom/client', 'qrcode'], exclude: ['aws-amplify', 'aws-amplify/auth'] },
    server: { host: '127.0.0.1', port, strictPort: true, hmr: false, open: false, cors: false, headers: { 'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' }, fs: { strict: true, allow: [siteRoot], deny: ['.env', '.env.*', '*.pem', '*.key', '**/.git/**', '**/.aws/**'] } },
  });
  await server.listen();
  const address = server.httpServer.address();
  const origin = `http://127.0.0.1:${address.port}`;
  return { server, origin, url: `${origin}/e/igreja-preview/encontro-preview`, close: () => server.close() };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { port: { type: 'string', default: '5206' }, 'api-origin': { type: 'string', default: 'http://127.0.0.1:5203/api' } } });
  const preview = await startPublicEventPreview({ port: Number(values.port), apiOrigin: values['api-origin'] });
  console.log(`SIMULAÇÃO LOCAL · sem cobrança real\n${preview.url}\nStudio e API de demonstração: ${new URL(values['api-origin']).origin}`);
  let closing = false;
  const close = async () => { if (closing) return; closing = true; await preview.close(); process.exit(0); };
  process.once('SIGINT', close); process.once('SIGTERM', close);
}
