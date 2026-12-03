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
    const recentKey='word-review-recent-v2', maxInterval=30;
    let aliases={}, upgrading=false, pendingCount=0, upgradeError='';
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
        const history=read(recentKey,null)??read('word-review-recent-v1',[]).map(legacy=>({legacy}));
        const interval=candidates.length>maxInterval?maxInterval:Math.floor(candidates.length/2);
        const recent=history.slice(Math.max(0,history.length-interval));
        const pool=candidates;
        // A historical spelling can split into two headwords. Relax the oldest draw only if every card is blocked.
        while(recent.length){
            const blocked=new Set(recent.flatMap(h=>typeof h==='string'?[h]:[h.legacy,...(Object.hasOwn(aliases,h.legacy)?aliases[h.legacy]:[])]));
            candidates=pool.filter(w=>!blocked.has(w.spelling));
            if(candidates.length)break;
            recent.shift();candidates=pool;
        }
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
        save(recentKey,[...history.slice(1-maxInterval),card.positions.some(p=>!p)?{legacy:card.spelling}:card.spelling]);
    }
    function offer(container,entry,meaning){
        const button=document.createElement('button');
        button.className='add-word';
        container.append(button);
        const saved=()=>{button.disabled=true;button.textContent='已收藏 · '+entry.lemma;};
        button.textContent='添加到单词表';
        if(WordStore.containsEntry(entry.lemma,meaning)){saved();return;}
        button.onclick=()=>{
            if(!canTranslate()||!button.isConnected)return;
            try{
                if(!WordStore.addEntry(JSON.stringify(entry),meaning))throw Error('保存失败');
                saved();
            }catch(e){
                button.textContent='重试添加';
                dialog('词卡未能添加',e.message,'知道了',()=>{});
            }
        };
    }
    function open(element){
        host=element;scope='all';mode='review';listBank='new';listPage=0;
        aliases=JSON.parse(WordStore.reviewAliases());
        try{entries=JSON.parse(WordStore.list());}
        catch{host.innerHTML='<h1>单词表复习</h1><p>无法读取本机单词表。</p><button class="action" data-nav="words">重新读取</button>';return;}
        nextCard();render();upgrade();
    }
    function upgradeStatus(){
        const element=host?.querySelector('.upgrade-status');
        if(!element)return;
        element.hidden=!pendingCount;
        if(!pendingCount)return;
        element.textContent=(upgradeError||'正在补全旧词卡')+' · 剩余 '+pendingCount+' 条文中义 ';
        if(upgradeError){
            const button=document.createElement('button');
            button.className='action';button.textContent=Tablet.enabled()?'继续补全':'输入 API Key';
            button.onclick=()=>Tablet.enabled()?upgrade():setup(upgrade);
            element.append(button);
        }
    }
    async function oldDictionary(item){
        const payload={selected:item.word,previousMeaning:item.meaning};
        for(const key of JSON.parse(WordStore.sourceLookups(item.meaning))){
            const match=/^paper-v1:(\d+)-(\d+):(\[.*\])$/.exec(key);
            if(!match)continue;
            const [ids,selected]=JSON.parse(match[3]);
            const paper=PAPERS[match[1]]?.[match[2]];
            if(!paper||ids.length!==1||selected.toLowerCase()!==item.word.toLowerCase())continue;
            const id=ids[0],q=paper.qs.find(q=>id==='q'+q.n||id.startsWith('o'+q.n));
            const context=q?(id[0]==='q'?q.stem:q.choices[ABC.indexOf(id.slice(-1))]):paper.paras[Number(id.slice(1))];
            if(!context)continue;
            const matches=[...context.matchAll(tokenPattern)].filter(m=>m[0].toLowerCase()===selected.toLowerCase());
            if(matches.length===1){
                const cached=Tablet.cached('dictionary-v3:'+JSON.stringify([key,1]));
                if(cached)return cached;
                // Share the request and cache with a lookup in this exact paper.
                payload.selected=selected;payload.context=context;payload.occurrence=1;
                if(q)payload.question=q.stem;
                return cachedRequest('dictionary-v3:'+JSON.stringify([key,1]),payload,false);
            }
            if(!payload.context){payload.context=context;if(q)payload.question=q.stem;}
        }
        const key='dictionary-v3:legacy:'+JSON.stringify([item.word,item.meaning,payload.context||'']);
        return cachedRequest(key,payload,false);
    }
    function refreshUpgradedCard(sourceId,targetId){
        if(!host?.isConnected)return;
        entries=JSON.parse(WordStore.list());aliases=JSON.parse(WordStore.reviewAliases());
        const visible=card&&entries.find(w=>w.id===(card.id===sourceId&&targetId?targetId:card.id));
        if(mode==='review'&&(!visible||(scope!=='all'&&visible.bank!==scope)))nextCard();
        else card=visible;
        render();
    }
    async function upgrade(){
        if(upgrading||document.hidden)return;
        upgrading=true;upgradeError='';
        try{
            const pending=JSON.parse(WordStore.pendingUpgrades());
            pendingCount=pending.length;upgradeStatus();
            for(const item of pending){
                if(document.hidden)break;
                try{
                    const json=await oldDictionary(item);
                    const target=WordStore.upgradeMeaning(item.id,item.meaning,json);
                    pendingCount--;refreshUpgradedCard(item.id,target);
                }catch(e){
                    upgradeError=e.message||'旧词卡补全暂停';
                    if(!upgradeError.includes('译文不完整'))break;
                }
            }
        }finally{upgrading=false;upgradeStatus();}
    }
    function filters(){
        const counts={all:entries.length,new:0,forgot:0,fuzzy:0,known:0};
        for(const w of entries)counts[w.bank]++;
        const current=mode==='review'?scope:listBank;
        return `<div class="bankfilters" aria-label="${mode==='review'?'抽词范围':'查看词库'}">${(mode==='review'?['all',...banks]:banks).map(k=>`<button data-bank="${k}" aria-pressed="${k===current}" class="${k===current?'on':''}">${labels[k]} <small>${counts[k]}</small></button>`).join('')}</div>`;
    }
    const posLabels={
        n:'n.',noun:'n.',名词:'n.',可数名词:'n.',不可数名词:'n.',专有名词:'n.',
        v:'v.',vt:'v.',vi:'v.',verb:'v.',动词:'v.',及物动词:'v.',不及物动词:'v.',
        adj:'adj.',adjective:'adj.',形容词:'adj.',adv:'adv.',adverb:'adv.',副词:'adv.',
        pron:'pron.',pronoun:'pron.',代词:'pron.',prep:'prep.',preposition:'prep.',介词:'prep.',
        conj:'conj.',conjunction:'conj.',连词:'conj.',det:'det.',determiner:'det.',限定词:'det.',
        art:'art.',article:'art.',冠词:'art.',aux:'aux.',auxiliary:'aux.',助动词:'aux.',
        mod:'mod.',modal:'mod.',情态动词:'mod.',num:'num.',numeral:'num.',数词:'num.',
        int:'int.',interj:'int.',interjection:'int.',感叹词:'int.',叹词:'int.',
        part:'part.',particle:'part.',小品词:'part.',助词:'part.',
        abbr:'abbr.',缩写:'abbr.',pref:'pref.',前缀:'pref.',suff:'suff.',后缀:'suff.'
    };
    function shortPos(pos=''){
        const key=pos.toLowerCase().split(/[（(]/)[0].replace(/[.\s]/g,'');
        return Object.hasOwn(posLabels,key)?posLabels[key]:pos;
    }
    function contextGloss(text,pos=''){
        const prefix=/^([a-z]+\.|[\u4e00-\u9fff]{1,6}词)[\s：:，,、；;]+/i.exec(text);
        const labeled=prefix&&Object.hasOwn(posLabels,prefix[1].toLowerCase().replace('.',''));
        const meaning=labeled?text.slice(prefix[0].length):text;
        const tag=shortPos(pos||(labeled?prefix[1]:''));
        return {meaning,pos:tag,label:tag?tag+' '+meaning:meaning};
    }
    function definitionsByPos(groups){
        const byPos=new Map();
        for(const g of groups){
            const pos=shortPos(g.pos);
            if(!byPos.has(pos))byPos.set(pos,new Set());
            for(const d of g.definitions)byPos.get(pos).add(d.trim());
        }
        return byPos;
    }
    function sensesHtml(groups,excluded=[]){
        const byPos=definitionsByPos(groups);
        for(const gloss of excluded)byPos.get(gloss.pos)?.delete(gloss.meaning);
        return [...byPos].filter(([,defs])=>defs.size).map(([pos,defs])=>
            `<p><b>${esc(pos)}</b> ${[...defs].map(esc).join('；')}</p>`).join('');
    }
    function meanings(w){
        const definitions=definitionsByPos(w.senses),highlighted=new Map();
        w.meanings.forEach((text,i)=>{
            let {pos,meaning}=contextGloss(text.trim(),w.positions[i]);
            if(!pos){
                // Older cards may have no part of speech. Use a dictionary match only when it is unique.
                const matches=[...definitions].filter(([,defs])=>defs.has(meaning));
                if(matches.length===1)pos=matches[0][0];
            }
            if(!definitions.has(pos))definitions.set(pos,new Set());
            if(!highlighted.has(pos))highlighted.set(pos,new Set());
            highlighted.get(pos).add(meaning);
        });
        return [...definitions].map(([pos,defs])=>{
            const first=highlighted.get(pos)||new Set();
            const items=Array.from(first,d=>`<strong>${esc(d)}</strong>`);
            for(const d of defs)if(!first.has(d))items.push(esc(d));
            return `<p>${pos?esc(pos)+' ':''}${items.join('；')}</p>`;
        }).join('');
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
        host.innerHTML=`<div class="heading"><h1>单词表复习</h1><div class="bookmodes"><button data-mode="review" aria-pressed="${!listMode}">抽词复习</button><button data-mode="list" aria-pressed="${listMode}">词库列表</button></div></div><p class="upgrade-status muted" hidden></p>${filters()}${listMode?list():review()}`;
        upgradeStatus();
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
    return {open,offer,back,sensesHtml,contextGloss,upgrade};
})();
window.addEventListener('load',Vocabulary.upgrade);
window.addEventListener('online',Vocabulary.upgrade);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)Vocabulary.upgrade();});

