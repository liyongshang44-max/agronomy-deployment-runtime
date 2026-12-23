// Trusted static presentation only. Existing loopback reviewer host controls
// identity and generates the CSP nonce. No source bytes or credentials injected.
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('./customer-pdf-review-workbench-v1.html',import.meta.url),'utf8');
const script=readFileSync(new URL('./customer-pdf-review-workbench-browser-v1.js',import.meta.url),'utf8');
const marker='<script type="module" src="./workbench.mjs"></script>';
export function renderCustomerPdfReviewerWorkbenchV1({nonce,sessionGateway=false}={}){
 if(typeof sessionGateway!=='boolean'||typeof nonce!=='string'||!(/^[A-Za-z0-9+/_=-]{16,128}$/).test(nonce)||html.split(marker).length!==2||/<\/script/i.test(script))throw Error('PRIVATE_PDF_REVIEW_WORKBENCH_ASSET_INVALID');
 return html.replace('<style>',()=>`<style nonce="${nonce}">`).replace(marker,()=>`<script type="module" nonce="${nonce}">${sessionGateway?script.replace('const sessionGateway=false;','const sessionGateway=true;'):script}</script>`);
}
