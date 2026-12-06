import { createFileRoute } from '@tanstack/react-router';
import { SOCIAL_PROVIDER_IDS } from '@/lib/social/providers';
export const Route=createFileRoute('/api/public/oauth/$provider/return')({staticData:{sitemap:false},server:{handlers:{GET:async({request,params})=>{
 if(!SOCIAL_PROVIDER_IDS.some(provider=>provider===params.provider))return new Response('Unknown provider',{status:404});
 const url=new URL(request.url);const state=url.searchParams.get('state') ?? '';const code=url.searchParams.get('code') ?? '';
 const success=/^[a-f0-9]{64}$/.test(state) && code.length>0 && code.length<=4000 && !url.searchParams.has('error');
 const message=JSON.stringify({type:'ownerOAuthResult',provider:params.provider,state:success ? state:null,code:success ? code:null}).replace(/</g,'\\u003c');
 const nonce=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
 const html=`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Account authorization — ReviewGeniePro</title></head><body><p>${success ? 'Returning authorization to your business…':'Authorization was declined or incomplete. Close this window and try again.'}</p><script nonce="${nonce}">if(window.opener){window.opener.postMessage(${message},window.location.origin);window.close();}</script></body></html>`;
 return new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':`default-src 'none'; script-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'`}});
}}}});
