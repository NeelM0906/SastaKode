// Emit only the approved Terminal design. The site's CSP requires external scripts.
import {readFileSync,writeFileSync,cpSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const read=name=>readFileSync(name,'utf8');
const write=(name,body)=>writeFileSync('../cloud/public/'+name,body);
const source=read('concepts.html');
const fragment=id=>source.split('<template id="sk-'+id+'-tpl">')[1].split('</template>')[0].trim();
const main=source.split('<div class="sk-page sk-terminal">')[1].split('</section>')[0].trim().slice(0,-6).trim();
const header=fragment('head').replace('<span class="sk-logo"></span>','<img class="sk-logo" src="/logo.svg" alt="">')
 .replace('https://sastakode-pilot.vercel.app/', '/download.html').replace(' target="_blank" rel="noopener noreferrer"','');
const form=fragment('sign').replace('<form>', '<form method="post" action="/api/access">')
 .replace('type="email"', 'name="email" type="email" maxlength="254"')
 .replace('<button type="submit">','<input tabindex="-1" class="sk-trap" name="website" aria-hidden="true" autocomplete="off"><button type="submit">');
const html=main.replace('<header class="sk-head"></header>','<header class="sk-head">'+header+'</header>')
 .replace('<div class="sk-sign"></div>', '<div class="sk-sign">'+form+'</div>');
write('index.html',`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sastakode — Early access</title>
<meta name="description" content="Request early access to Sastakode, a coding agent with curated models. Plan changes, review edits and approve commands.">
<meta name="theme-color" content="#121211">
<link rel="icon" href="/logo.svg">
<link rel="stylesheet" href="/home.css">
<script defer src="/home.js"></script>
</head>
<body>
<div id="sk-preview"><div class="sk-single"><div class="sk-page sk-terminal">
${html}
<dialog aria-labelledby="about-title">
<button class="sk-close" aria-label="Close">×</button>
${fragment('about').replace('https://sastakode-pilot.vercel.app/privacy.html', '/privacy.html').replace('<h2>', '<h2 id="about-title">').replace('</details>', '</details><details><summary>How is my email used?</summary><p>We store your email and request date to manage early access and send your invitation. Submitting a request does not guarantee a place.</p></details>')}
</dialog>
</div></div></div>
</body></html>`);
const styles=read('terminal.html').split('<style>')[1].split('</style>')[0];
write('home.css',styles+`
body{background:#121211}
.sk-trap{position:absolute;left:-10000px;width:1px;height:1px}
.sk-shell form button:disabled{cursor:wait;opacity:.7}
.sk-shell .sk-note{font-size:clamp(12px,1.1cqw,16px);line-height:1.5;color:#e8e7e1;letter-spacing:0}
.sk-note[data-error]{color:#ff9466}
.sk-shell .sk-type:focus-visible{outline-offset:8px}
.sk-page .sk-shell{padding-bottom:max(72px,6cqw)}
`);
cpSync('fonts','../cloud/public/fonts',{recursive:true});
const wordmark=read('main.js').split('  const wordmark=')[1].split('  if(globalThis.Tweak)')[0];
write('home.js',read('signup.js')+'\nconst wordmark='+wordmark);
