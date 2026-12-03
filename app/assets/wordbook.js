'use strict';
const Vocabulary=(()=>{
    const labels={all:'全词库',new:'未复习',forgot:'不记得',fuzzy:'模糊',known:'记得'};
    const banks=['new','forgot','fuzzy','known'];
    const weights={priority:12,fuzzy:5,known:3};
    const bucket=b=>b==='new'||b==='forgot'?'priority':b;
    const pick=items=>items[Math.floor(Math.random()*items.length)];
    let host, entries=[], scope='all', mode='review', listBank='new', card=null, revealed=false, listPage=0;
    const pageSize=35;
    const seen=new Map();
    const recentKey='word-review-recent-v1', maxInterval=30;
    let slots=read('word-slots-v1',[]);
    function shuffle(items){
        for(let i=items.length-1;i>0;i--){
            const j=Math.floor(Math.random()*(i+1));
            [items[i],items[j]]=[items[j],items[i]];
        }
        return items;
    }
    function nextCard(){
        revealed=false;
        let candidates=entries.filter(w=>scope==='all'||w.bank===scope);
        if(!candidates.length){card=null;return;}
        const history=read(recentKey,[]);
        const interval=candidates.length>maxInterval?maxInterval:Math.floor(candidates.length/2);
        const blocked=new Set(history.slice(Math.max(0,history.length-interval)));
        candidates=candidates.filter(w=>!blocked.has(w.spelling));
        let group=scope;
        if(scope==='all'){
            if(!slots.length)slots=shuffle(Object.entries(weights).flatMap(([k,n])=>Array(n).fill(k)));
            const pools={priority:[],fuzzy:[],known:[]};
            for(const w of candidates)pools[bucket(w.bank)].push(w);
            // Use an outstanding quota whose bank still has eligible words.
            let slot=slots.findIndex(k=>pools[k].length);
            if(slot<0)slot=0;
            group=slots.splice(slot,1)[0];
            if(!pools[group].length){
                group=pools.priority.length?'priority':pick(
                    Object.entries(weights).flatMap(([k,n])=>pools[k].length?Array(n).fill(k):[])
                );
            }
            save('word-slots-v1',slots);
            candidates=pools[group];
        }
        const key=scope+'/'+group;
        if(!seen.has(key))seen.set(key,new Set());
        const drawn=seen.get(key);
        let fresh=candidates.filter(w=>!drawn.has(w.id));
        if(!fresh.length){drawn.clear();fresh=candidates;}
        card=pick(fresh);drawn.add(card.id);
        save(recentKey,[...history.slice(1-maxInterval),card.spelling]);
    }
    function offer(container,word,meaning,context){
        const button=document.createElement('button');
        button.className='add-word';
        container.querySelector('.xbtn').before(button);
        const key='dictionary-v1:'+JSON.stringify([word,context,meaning]);
        const saved=lemma=>{button.disabled=true;button.textContent='已收藏 · '+lemma;};
        button.textContent='添加到单词表';
        const cached=Tablet.cached(key);
        if(cached){
            const lemma=JSON.parse(cached).lemma;
            if(WordStore.containsEntry(lemma,meaning)){saved(lemma);return;}
        }
        const add=async()=>{
            if(!canTranslate()||!button.isConnected)return;
            if(!Tablet.enabled()&&!cached){setup(add);return;}
            button.disabled=true;button.textContent='正在整理词卡…';
            try{
                const json=await request(key,{selected:word,context,meaning},false);
                if(!WordStore.addEntry(json,meaning))throw Error('保存失败');
                saved(JSON.parse(json).lemma);
            }catch(e){
                button.disabled=false;button.textContent='重试添加';
                if(button.isConnected&&canTranslate())dialog('词卡未能添加',e.message,'知道了',()=>{});
            }
        };
        button.onclick=add;
    }
    function open(element){
        host=element;scope='all';mode='review';listBank='new';listPage=0;
        try{entries=JSON.parse(WordStore.list());}
        catch{host.innerHTML='<h1>单词表复习</h1><p>无法读取本机单词表。</p><button class="action" data-nav="words">重新读取</button>';return;}
        nextCard();render();
    }
    function filters(){
        const counts={all:entries.length,new:0,forgot:0,fuzzy:0,known:0};
        for(const w of entries)counts[w.bank]++;
        const current=mode==='review'?scope:listBank;
        return `<div class="bankfilters" aria-label="${mode==='review'?'抽词范围':'查看词库'}">${(mode==='review'?['all',...banks]:banks).map(k=>`<button data-bank="${k}" aria-pressed="${k===current}" class="${k===current?'on':''}">${labels[k]} <small>${counts[k]}</small></button>`).join('')}</div>`;
    }
    function meanings(w){
        const senses=w.senses.map(g=>`<p><b>${esc(g.pos)}</b>　${g.definitions.map(esc).join('；')}</p>`).join('');
        return senses+w.meanings.map(s=>`<p>${senses?'文中义　':''}${esc(s)}</p>`).join('');
    }
    function review(){
        if(!card)return `<div class="wordempty"><h2>${entries.length?'这个词库暂时没有单词':'单词表还是空的'}</h2><p>${entries.length?'可以切换到其他词库继续复习。':'在真题中点一个英文单词，看到中文释义后点「添加到单词表」。'}</p><button class="action" ${entries.length?'data-bank="all"':'data-nav="archive"'}>${entries.length?'从全词库抽取':'打开年份目录'}</button></div>`;
        return `<article class="wordcard enter" data-word-id="${card.id}"><div class="wordorigin"><i></i>${labels[card.bank]}</div><div class="wordface"><h2 lang="en">${esc(card.word)}</h2>${revealed?`<div class="gloss" lang="zh-CN">${meanings(card)}</div>`:'<button class="action reveal" id="reveal">显示中文</button>'}</div><div class="wordactions"><button data-rate="forgot">不记得</button><button data-rate="fuzzy">模糊</button><button data-rate="known">记得</button><button class="remove-word" data-remove="${card.id}">移除单词</button></div></article>`;
    }
    function list(){
        const words=entries.filter(w=>w.bank===listBank);
        if(!words.length)return `<div class="wordempty"><h2>「${labels[listBank]}」词库为空</h2><p>收藏新词、标记复习结果或从其他词库移入后，可在这里查看。</p></div>`;
        listPage=Math.min(listPage,Math.floor((words.length-1)/pageSize));
        const begin=listPage*pageSize;
        return `<div class="wordlist">${words.slice(begin,begin+pageSize).map(w=>`<div class="wordrow"><div><b lang="en">${esc(w.word)}</b><div class="wordgloss">${meanings(w)}</div></div><div class="rowactions"><select aria-label="移动 ${esc(w.word)} 到其他词库" data-move="${w.id}"><option value="">移动到…</option>${banks.filter(b=>b!==listBank).map(b=>`<option value="${b}">${labels[b]}</option>`).join('')}</select><button data-remove="${w.id}">移除</button></div></div>`).join('')}</div>${words.length>pageSize?`<div class="bookpages"><button class="action" data-offset="-1" ${listPage?'':'disabled'}>上一页</button><small>${listPage+1} / ${Math.ceil(words.length/pageSize)}</small><button class="action" data-offset="1" ${begin+pageSize>=words.length?'disabled':''}>下一页</button></div>`:''}`;
    }
    function render(){
        const listMode=mode==='list';
        host.innerHTML=`<div class="heading"><h1>单词表复习</h1><div class="bookmodes"><button data-mode="review" aria-pressed="${!listMode}">抽词复习</button><button data-mode="list" aria-pressed="${listMode}">词库列表</button></div></div>${filters()}${listMode?list():review()}`;
        host.onclick=click;
        host.onchange=e=>{if(e.target.matches('select[data-move]')&&e.target.value)change(+e.target.dataset.move,e.target.value);};
    }
    function change(id,destination){
        const w=entries.find(w=>w.id===id);
        if(!w)return;
        try{
            if(destination){
                if(!WordStore.move(id,destination))throw Error();
                w.bank=destination;
            }else{
                if(!WordStore.remove(id))throw Error();
                entries=entries.filter(w=>w.id!==id);
            }
        }catch{dialog('单词表未能保存','请重新读取后再试。','重新读取',()=>open(host));return;}
        if(mode==='review')nextCard();
        render();
    }
    function click(e){
        const button=e.target.closest('button');if(!button)return;
        const d=button.dataset;
        if(d.mode){
            if(mode===d.mode)return;
            mode=d.mode;
            if(mode==='list'){listBank=scope==='all'?(card?.bank||'new'):scope;listPage=0;}
            else nextCard();
            render();return;
        }
        if(d.bank){
            if(mode==='list'){listBank=d.bank;listPage=0;}
            else if(scope!==d.bank){scope=d.bank;nextCard();}
            render();return;
        }
        if(button.id==='reveal'){revealed=true;render();return;}
        if(d.rate&&card){change(card.id,d.rate);return;}
        if(d.remove){
            const id=+d.remove,w=entries.find(w=>w.id===id);
            if(w)dialog('移除单词？',`从单词表移除 ${w.word} 及已收藏的释义。`,'移除',()=>change(id,null));
        }
        if(d.offset){listPage+=Number(d.offset);render();host.scrollTop=0;}
    }
    function back(){if(mode!=='list')return false;mode='review';nextCard();render();return true;}
    return {open,offer,back};
})();

