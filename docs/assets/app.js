(function(){
  var root=document.documentElement;
  var store={get:function(k){try{return localStorage.getItem(k)}catch(e){return null}},
             set:function(k,v){try{localStorage.setItem(k,v)}catch(e){}}};

  // 主题
  var tb=document.getElementById('themeBtn');
  if(tb){tb.addEventListener('click',function(){
    var next=root.getAttribute('data-theme')==='dark'?'light':'dark';
    root.setAttribute('data-theme',next);store.set('ammh-theme',next);
  });}

  // 字号
  var sizes=[15,16,17,18,19,20];
  function setFs(v){v=Math.min(20,Math.max(15,v));root.style.setProperty('--fs',v+'px');store.set('ammh-fs',v+'px');
    document.dispatchEvent(new CustomEvent('fschange',{detail:v}));}
  function curFs(){return parseInt(store.get('ammh-fs')||'17',10)||17;}
  var d=document.getElementById('fsDown'),u=document.getElementById('fsUp');
  if(d)d.addEventListener('click',function(){setFs(curFs()-1)});
  if(u)u.addEventListener('click',function(){setFs(curFs()+1)});

  // 阅读进度
  var bar=document.getElementById('progress');
  if(bar){
    var tick=function(){
      var h=document.documentElement.scrollHeight-window.innerHeight;
      var p=h>0?Math.min(1,window.scrollY/h):0;
      bar.style.transform='scaleX('+p+')';
    };
    window.addEventListener('scroll',tick,{passive:true});window.addEventListener('resize',tick);tick();
  }

  // 抽屉
  var db=document.getElementById('drawerBtn'),scrim=document.getElementById('scrim');
  if(db)db.addEventListener('click',function(){document.body.classList.toggle('drawer-open')});
  if(scrim)scrim.addEventListener('click',function(){document.body.classList.remove('drawer-open')});
  document.addEventListener('keydown',function(e){if(e.key==='Escape')document.body.classList.remove('drawer-open')});

  // 侧边目录
  var toc=document.getElementById('toc');
  var slug=document.body.getAttribute('data-slug');
  if(toc&&slug){
    var current=location.pathname.split('/').pop()||'';
    fetch('list.json').then(function(r){return r.json()}).then(function(data){
      var frag=document.createDocumentFragment();
      data.items.forEach(function(it){
        var li=document.createElement('li');
        if(it[2]===current)li.className='on';
        var a=document.createElement('a');
        a.href=it[2];
        var n=document.createElement('span');n.className='n';n.textContent=it[0];
        var t=document.createElement('span');t.textContent=it[1];
        a.appendChild(n);a.appendChild(t);li.appendChild(a);frag.appendChild(li);
      });
      toc.appendChild(frag);
      var on=toc.querySelector('li.on');
      if(on)on.scrollIntoView({block:'center'});
      var f=document.getElementById('tocFilter');
      if(f)f.addEventListener('input',function(){
        var q=f.value.trim().toLowerCase();
        Array.prototype.forEach.call(toc.children,function(li){
          li.style.display=!q||li.textContent.toLowerCase().indexOf(q)>-1?'':'none';
        });
      });
    }).catch(function(){});
  }

  // 目录页筛选
  var lf=document.getElementById('listFilter');
  if(lf){
    var list=document.getElementById('chapterList'),empty=document.getElementById('listEmpty'),count=document.getElementById('listCount');
    var total=list.children.length;
    if(count)count.textContent=total+' 章';
    lf.addEventListener('input',function(){
      var q=lf.value.trim().toLowerCase(),shown=0;
      Array.prototype.forEach.call(list.children,function(li){
        var hit=!q||li.textContent.toLowerCase().indexOf(q)>-1;
        li.style.display=hit?'':'none';if(hit)shown++;
      });
      if(empty)empty.hidden=shown>0;
      if(count)count.textContent=shown+' / '+total;
    });
  }

  // 首页搜索 + 继续阅读
  var si=document.getElementById('searchInput');
  if(si){
    var box=document.getElementById('searchResults'),data=null,loading=false;
    var load=function(){
      if(data||loading)return;
      loading=true;
      fetch('data/search.json').then(function(r){return r.json()}).then(function(d){data=d;render(si.value)});
    };
    var labels={};
    var render=function(q){
      if(!data)return;
      q=(q||'').trim().toLowerCase();
      if(!q){box.classList.remove('show');box.innerHTML='';return;}
      data.items.forEach(function(it){if(!labels[it.s])labels[it.s]=(data.books.find(function(b){return b.slug===it.s})||{}).title||''});
      var hits=data.items.filter(function(it){return (it.t+' '+it.n).toLowerCase().indexOf(q)>-1}).slice(0,24);
      box.innerHTML=hits.length?hits.map(function(it){
        return '<a class="sr-item" href="'+it.s+'/'+it.f+'"><span class="b">'+labels[it.s]+'</span><span class="t">'+it.t+'</span></a>';
      }).join(''):'<div class="sr-empty">没有匹配的章节</div>';
      box.classList.add('show');
    };
    si.addEventListener('focus',load);
    si.addEventListener('input',function(){if(data)render(si.value);else{load();}});
    document.addEventListener('click',function(e){if(!box.contains(e.target)&&e.target!==si)box.classList.remove('show')});
    document.addEventListener('keydown',function(e){if(e.key==='Escape')box.classList.remove('show')});
  }

  var cont=document.getElementById('continue');
  if(cont){
    var last=store.get('ammh-last');
    if(last){
      try{
        var o=JSON.parse(last);
        cont.hidden=false;
        cont.innerHTML='<a href="'+o.u+'"><span>继续上次阅读</span><small>'+o.t+'</small><span>→</span></a>';
      }catch(e){}
    }
  }
  // 记录最后阅读章节
  if(document.body.classList.contains('is-chapter')){
    var h1=document.querySelector('.ch-head h1');
    if(h1){store.set('ammh-last',JSON.stringify({u:location.pathname.split('/').slice(-2).join('/'),t:h1.textContent.trim()}));}
  }
})();
