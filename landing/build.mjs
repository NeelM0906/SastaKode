import {readFileSync,writeFileSync} from 'node:fs';
import {chdir} from 'node:process';
import {fileURLToPath} from 'node:url';
chdir(fileURLToPath(new URL('.',import.meta.url)));
const read=file=>readFileSync(file,'utf8');
const fontCSS=inline=>['Regular','SemiBold'].map((name,i)=>{
  const file='fonts/Geist-'+name+'.otf';
  const url=inline?'data:font/otf;base64,'+readFileSync(file).toString('base64'):file;
  return '@font-face{font-family:"SK Geist";font-weight:'+(i?600:400)+';src:url("'+url+'") format("opentype");font-display:swap}';
}).join('');
const source=read('concepts.html');
const script='<script>(()=>{\n'+read('lookout.js')+'\n'+read('main.js')+'\n})();</script>';
const css=read('style.css');
for(const name of ['Lookout','Receipt','Terminal']){
 const page=source.replace(/<section data-variant="(\w+)"[\s\S]+?<\/section>/g,(section,variant)=>variant===name?section.replace(' hidden>','>'):'').replace('viz-carousel','sk-single');
 const file=name.toLowerCase()+'.html';
 if(process.argv[2] && name==='Terminal')writeFileSync(process.argv[2],'<style>'+fontCSS(true)+css+'</style>\n'+page+script);
 const html='<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Sastakode — Early access</title><link rel="icon" href="logo.svg"><style>body{margin:0}#sk-preview .sk-single .sk-page{--height:max(670px,100svh,62cqw);--mobile-height:max(690px,100svh)}'+fontCSS(false)+css+'</style></head>\n<body>'+page+script+'</body></html>';
 writeFileSync(file,html);
 if(name==='Terminal')writeFileSync('index.html',html);
}
