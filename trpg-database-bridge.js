/* ===== TRPG 角色網站連動（postMessage）=====
 * 只在「由別的視窗開啟」或「放在 iframe 裡」時啟用；單獨開啟時完全不影響原本功能。
 * 流程：編輯器載入後通知網站 → 網站傳圖片進來 → 輸出後按「送回網站」把檔案傳回去。
 * 訊息格式（網站 → 編輯器）：{type:'trpg-load', blob, name}　{type:'trpg-saved', msg}
 * 訊息格式（編輯器 → 網站）：{type:'trpg-editor-ready'}　{type:'trpg-result', blob, name, w, h}
 */
(function(){
 var host=window.opener||(window.parent!==window?window.parent:null);
 if(!host)return;
 var hostOrigin=null;
 function send(m){try{host.postMessage(m,hostOrigin||'*')}catch(e){}}
 /* 網站整個重新整理後，原本開啟編輯器的頁面已不存在（host.closed）：改找名為 trpg-shell 的網站外殼視窗 */
 function liveHost(){
  if(host&&!host.closed)return;
  var h=null;try{h=window.open('','trpg-shell')}catch(e){}
  if(h){try{if(h.location.href==='about:blank'){h.close();h=null}}catch(e){/* 跨網域＝找到網站了 */}}
  if(h)host=h}
 addEventListener('message',function(e){
  if(e.source!==host)return;
  if(hostOrigin&&e.origin!==hostOrigin)return;
  var d=e.data;if(!d||typeof d!=='object')return;
  if(d.type==='trpg-load'&&d.blob instanceof Blob){
   hostOrigin=e.origin;
   var f=new File([d.blob],d.name||'image.png',{type:d.blob.type||''}),nm=d.name||'image',t0=Date.now();
   (function go(){
    /* 編輯器剛開啟時若有「復原上次編輯」的詢問視窗（PB=1），要等使用者選完才能匯入 */
    if(PB||EX.run||GE.busy){msg('等待編輯器就緒…（若畫面上有「復原上次編輯」的選項，請先選擇）',1);if(Date.now()-t0<120000)setTimeout(go,400);return}
    var n=clips.length;
    Promise.resolve(importFiles([f])).then(function(){
     if(clips.length>n){openClip(clips[clips.length-1].id,1);msg('已從網站載入：'+nm+'。編輯後按「輸出」，再按「送回網站」。')}
    })})();
  }else if(d.type==='trpg-saved'){msg(d.msg||'已存到網站。')}
 });
 var res=document.getElementById('res');
 function addBtn(){
  var a=res.querySelector('a[download]');
  if(!a||res.querySelector('#trpgBack'))return;
  var b=document.createElement('button');b.type='button';b.id='trpgBack';b.className='pri';b.textContent='送回網站';b.style.marginLeft='8px';
  b.onclick=function(){
   liveHost();
   b.disabled=true;b.textContent='傳送中…';
   fetch(a.href).then(function(r){return r.blob()}).then(function(bl){
    var im=res.querySelector('img');
    send({type:'trpg-result',blob:bl,name:a.getAttribute('download'),w:im?im.naturalWidth:0,h:im?im.naturalHeight:0});
    b.textContent='已送出';setTimeout(function(){b.disabled=false;b.textContent='送回網站'},2500)
   }).catch(function(err){b.disabled=false;b.textContent='送回網站';msg('送回失敗：'+(err.message||err),1)})};
  a.parentNode.appendChild(b)}
 new MutationObserver(addBtn).observe(res,{childList:true,subtree:true});
 send({type:'trpg-editor-ready'});
})();
