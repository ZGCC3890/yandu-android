'use strict';
const $=sel=>document.querySelector(sel);
const app=$('#app'), overlay=$('#overlay'), popup=$('#translation');
const ABC='ABCD', years=Object.keys(PAPERS).map(Number).reverse();
const passageCount=years.reduce((count,y)=>count+PAPERS[y].length,0);
const questionRange=g=>g.qs[0].n+'–'+g.qs[g.qs.length-1].n;
const esc=text=>String(text).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const read=(key,def)=>{try{return JSON.parse(localStorage.getItem(key))??def;}catch{return def;}};
const save=(key,val)=>localStorage.setItem(key,JSON.stringify(val));
const records=read('attempts',{}), last=read('last',{}), yearly=read('year-tabs',{});
let year=PAPERS[last.y]?last.y:2026, pos=last.i||0, page='archive', reverse=read('reverse',false);
let showChinese=false, transVersion=0, prewarm, modalOk=null;
const scrolls=new Map();
const recKey=()=>`${year}-${pos}`;
const current=()=>PAPERS[year][pos];
const canTranslate=()=>page==='reader'&&Boolean(records[recKey()]?.graded);
let pendingWordTap=null;

function settleWordTap(commit=true){
    if(!pendingWordTap)return;
    const {timer,word,row}=pendingWordTap;
    pendingWordTap=null;
    clearTimeout(timer);
    if(!commit||!word.isConnected||page!=='reader')return;
    if(canTranslate())window.singleWord(word);
    else if(row)choose(row);
}

// v1.3 stored word marks by character offset. Move marks only in corrected text.
function migrateWordSpacing(){
    const changes={
        '2005-1':{
            o26A:{"0":[0,6,10,13,24,33,36,40,52,60,68,72]},
            o26B:{"4":[4,11],"13":[14,20,27],"27":[30,38],"37":[41],"41":[45,50],"53":[58,62]},
            q29:{"0":[0,10,13,17],"21":[25,30,37,41,56,59,65,72]},
        },
        '2005-3':{
            q38:{"0":[0,3,9],"10":[12],"14":[16,26,37,43,53,58,65]},
            q39:{"0":[0,4,16,19,29,34,37,48,55,61,65]},
        },
        '2006-0':{
            q24:{"4":[4,8],"14":[15],"29":[30],"33":[34],"39":[40],"46":[47],"56":[57],"59":[60],"69":[70]},
        },
        '2007-0':{
            q25:{"73":[73,76]},
        },
        '2007-1':{
            q28:{"71":[63],"73":[72]},
            o28C:{"12":[4],"14":[13],"19":[18],"22":[21],"25":[24],"33":[32],"37":[36],"42":[41],"47":[46,50]},
            o29A:{"51":[46,52]},
            q30:{"20":[12],"22":[21],"31":[30],"39":[38],"42":[41]},
        },
        '2007-2':{
            q31:{"7":[0],"9":[8],"23":[22],"32":[31],"36":[35],"39":[38],"47":[46],"57":[56],"62":[61,64]},
            q32:{"31":[25],"33":[32],"41":[40],"49":[48],"56":[55],"60":[59]},
        },
        '2007-3':{
            o38A:{"43":[43,52]},
        },
        '2009-1':{
            o30A:{"21":[21,25]},
        },
        '2009-2':{
            q33:{"60":[60,63]},
        },
        '2019-2':{
            o35B:{"43":[43,46]},
        },
        '2019-3':{
            q38:{"60":[60,65]},
        },
        '2022-3':{
            q38:{"55":[55,66]},
        },
    };
    let changed=false;
    for(const [passage,segments] of Object.entries(changes)){
        const attempt=records[passage];
        if(!attempt?.marks||attempt.markVersion===2)continue;
        const marks={};
        for(const [key,marked] of Object.entries(attempt.marks)){
            if(!marked)continue;
            const [id,offset]=key.split('-');
            const offsets=segments[id]?.[offset];
            if(offsets){for(const next of offsets)marks[id+'-'+next]=true;}
            else marks[key]=true;
        }
        attempt.marks=marks;
        attempt.markVersion=2;
        changed=true;
    }
    if(changed)save('attempts',records);
}
migrateWordSpacing();

function toggleWordMarks(words){
    const r=record(),marks=r.marks??={};
    const highlight=words.some(word=>!marks[word.dataset.mark]);
    for(const word of words){
        const key=word.dataset.mark;
        if(highlight)marks[key]=true;
        else delete marks[key];
        word.classList.toggle('inkmark',highlight);
    }
    r.markVersion=2;
    save('attempts',records);
}

function wordTap(word,row){
    if(pendingWordTap?.word===word){
        settleWordTap(false);
        closePopup();
        toggleWordMarks([word]);
        return;
    }
    settleWordTap();
    pendingWordTap={word,row,timer:setTimeout(settleWordTap,350)};
}

// Commit a single tap on an option before another control (including Submit) handles its click.
app.addEventListener('click',e=>{
    if(pendingWordTap&&pendingWordTap.word!==e.target.closest('.w'))settleWordTap(!canTranslate());
},true);
function record(){return records[recKey()]??=( {draft:{},graded:false,result:null} );}
function stats(y){
    let done=0,right=0;
    for(let i=0;i<4;i++){const r=records[`${y}-${i}`]?.result;if(r){done++;right+=r.score;}}
    return {done,right,rate:done?Math.round(100*right/(done*5))+'%':'—'};
}
function globalStats(){return years.reduce((s,y)=>{const a=stats(y);s.done+=a.done;s.right+=a.right;return s;},{done:0,right:0});}
function home(to='archive'){
    leaveReader(); page=to;
    const tabs=[['archive','▦','年份目录'],['words','Aa','单词表复习'],['stats','▥','正确率总览'],['settings','⚙','翻译与更新']];
    const total=globalStats();
    app.innerHTML=`<header class="mast"><i class="brandicon"></i><strong>研读</strong><small>考研英语一 · 阅读理解</small><span class="range">${years[years.length-1]} — ${years[0]}</span></header><div class="shell"><nav class="rail">${tabs.map(([id,icon,label])=>`<button class="railbtn ${id===to?'on':''}" data-nav="${id}"><span class="ico">${icon}</span><span>${label}</span></button>`).join('')}<div class="railbottom"><p><small>已交卷</small><small class="mono">${total.done} / ${passageCount}</small></p><div class="bar"><i style="width:${100*total.done/passageCount}%"></i></div></div></nav><section class="homebody enter"></section></div>`;
    const body=$('.homebody');
    if(to==='words'){Vocabulary.open(body);return;}
    if(to==='settings'){
        body.innerHTML=`<div class="settings"><h1>翻译与更新</h1><section><h2>GitHub 更新</h2><p id="updateStatus"></p><button class="action" id="checkUpdate">检查更新</button></section><section><h2>DeepSeek 翻译</h2><p>使用 deepseek-flash 接口，当前对应 DeepSeek V4.1 Flash（1017）。每篇交卷后会准备译文并缓存在本机。重做期间，译文会收起，再次交卷后可继续查看。</p><button class="action" id="setup">${Tablet.enabled()?'更换翻译凭据':'输入 API Key'}</button></section><section><h2>卷面操作</h2><p>双击原文、题干或选项中的单词可高亮，再双击同一处可取消。答题时单击选项作答。横拖可标记一行，长按后拖动可跨行标记。再划过已全部高亮的范围可取消。交卷后，单击任意英文单词查词，长按并拖动可翻译句段。</p></section><section><h2>真题来源</h2><p>2004–2025 年试题取自 Structured-Kaoyan-English；2026 年取自懒笔记英语真题。2004–2009 年收录英语分卷前的全国统考试卷。答案按本应用内的选项顺序批改。</p></section></div>`;
        window.refreshUpdateStatus();
        $('#checkUpdate').onclick=()=>Updates.checkNow();
        $('#setup').onclick=()=>setup(()=>home('settings'));return;
    }
    if(to==='stats'){
        body.innerHTML=`<h1>正确率总览</h1><div class="metrics"><div class="metric"><small>综合正确率</small><b>${total.done?Math.round(total.right/(5*total.done)*100)+'%':'—'}</b></div><div class="metric"><small>答对题数</small><b>${total.right}<small> / ${total.done*5}</small></b></div><div class="metric"><small>已交卷篇数</small><b>${total.done}<small> / ${passageCount}</small></b></div></div><p class="muted">每篇取最近一次交卷成绩，未交卷的篇目不计入正确率。</p><div class="statrow statlabels"><span>年份</span><span>篇目进度</span><span>答对 / 已批改</span><small>正确率</small></div>${years.map(y=>{const a=stats(y);return `<button class="statrow" data-year="${y}"><b>${y}</b><span><small>${a.done} / 4 篇</small><div class="bar"><i style="width:${25*a.done}%"></i></div></span><span class="mono">${a.right} / ${5*a.done}</span><strong>${a.rate}</strong></button>`;}).join('')}`;return;
    }
    const lastYear=last.y||2026, lastPos=last.i||0;
    body.innerHTML=`<div class="heading"><h1>年份目录</h1><span class="eyebrow">${years.length} 年 / ${passageCount} 篇</span></div><div class="hero"><div><small class="blue">${last.y?'最近打开':'从最新真题开始'}</small><h2>${lastYear} <span>·</span> Text ${lastPos+1}</h2><p>阅读 ${ABC[lastPos]}　/　第 ${questionRange(PAPERS[lastYear][lastPos])} 题</p></div><div class="decbooks" aria-hidden="true">${[...ABC].map(c=>`<i>${c}</i>`).join('')}</div><button class="action primary" id="resume">${last.y?'继续阅读':'打开试卷'}　→</button></div><div class="sectiontitle"><h2>历年真题</h2><button class="sort" id="sort">${reverse?'年份 ↑':'年份 ↓'}</button></div><div class="years">${(reverse?[...years].reverse():years).map(y=>{const a=stats(y),started=Object.keys(records).some(k=>k.startsWith(y+'-')&&Object.keys(records[k].draft).length);return `<button class="year ${a.done===4?'finished':started?'inprogress':''}" data-year="${y}"><b>${y}</b><span class="arrow">↗</span><small>${a.done?`已交 ${a.done}/4 篇 · ${a.rate}`:started?'练习中':'4 篇 · 20 题'}</small></button>`;}).join('')}</div>`;
    $('#resume').onclick=()=>openPaper(lastYear,lastPos);
    $('#sort').onclick=()=>{reverse=!reverse;save('reverse',reverse);home();};
}
function leaveReader(){
    settleWordTap(!canTranslate());
    if(page==='reader'&&$('#article'))scrolls.set(recKey(),[$('#article').scrollTop,$('#questions').scrollTop]);
    clearTimeout(prewarm); closePopup(); closeDialog();
}
function openPaper(y,i){
    leaveReader(); year=y; pos=i; page='reader'; showChinese=false;
    Object.assign(last,{y,i});yearly[y]=i;save('last',last);save('year-tabs',yearly);
    drawReader();
    const stored=scrolls.get(recKey());if(stored){$('#article').scrollTop=stored[0];$('#questions').scrollTop=stored[1];}

    updateTranslationAccess();
}
function updateTranslationAccess(){
    const allowed=canTranslate();
    $('#bilingual').disabled=!allowed;
    $('#bilingual').textContent=allowed?'对照译文':'交卷后可翻译';
    $('#markHint').textContent=allowed?'单击查词 · 双击切换标记':'横拖标记 · 长按跨行';
    clearTimeout(prewarm);
    if(allowed&&Tablet.enabled())prewarm=setTimeout(()=>full().catch(()=>{}),650);
}
const tokenPattern=/[A-Za-zÀ-ÖØ-öø-ÿ0-9]+(?:['’‐‑-][A-Za-zÀ-ÖØ-öø-ÿ0-9]+)*/g;
function words(s,id){
    let html='',end=0;
    const marks=record().marks;
    for(const m of s.matchAll(tokenPattern)){
        const key=id+'-'+m.index;
        html+=esc(s.slice(end,m.index))+`<span class="w${marks?.[key]?' inkmark':''}" data-mark="${key}">${esc(m[0])}</span>`;
        end=m.index+m[0].length;
    }
    return html+esc(s.slice(end));
}
const seg=(s,id,cls)=>`<span class="segment ${cls||''}" data-seg="${id}">${words(s,id)}</span>`;
function drawReader(){
    const g=current();
    app.innerHTML=`<header class="rhead"><button class="back" data-nav="archive" aria-label="回到年份目录">←</button><strong>${year}</strong><span class="rlabel">考研英语${year<2010?'':'一'}</span><nav class="tabs" aria-label="切换阅读篇目">${[...ABC].map((c,i)=>`<button class="${i===pos?'on':''}" data-tab="${i}" aria-label="阅读 ${c}" aria-pressed="${i===pos}">${c}</button>`).join('')}</nav><div class="tools"><small id="count"></small><button class="action primary" id="submit"></button></div></header><div class="reader enter"><section class="panel"><div class="phead"><strong>阅读原文</strong><button id="bilingual">对照译文</button></div><div class="scrollpane" id="article"><h1 class="passage-title">Text ${pos+1} <small>/ ${ABC[pos]}</small></h1>${g.paras.map((p,i)=>`<p class="paragraph"><span class="pn">${String(i+1).padStart(2,'0')}</span>${seg(p,'p'+i)}</p>`).join('')}</div></section><section class="panel"><div class="phead"><strong>题目 <small class="mono">${questionRange(g)}</small></strong><small id="markHint">双击切换标记</small></div><div class="scrollpane" id="questions"></div></section></div>`;
    drawQuestions();
    $('#bilingual').onclick=toggleChinese;
    $('#submit').onclick=submit;
}
function drawQuestions(){
    const g=current(),r=record(),graded=r.graded;
    $('#questions').innerHTML=(graded?`<div class="scorebox"><span>本篇成绩</span><b>${r.result.score} / 5</b></div>`:'')+g.qs.map(q=>{
        const chosen=r.draft[q.n],ok=chosen===q.answer;
        return `<div class="question" data-n="${q.n}"><div class="qhead"><span class="num">${q.n}.</span>${seg(q.stem,'q'+q.n,'stem')}</div>${q.choices.map((s,i)=>{const c=ABC[i];return `<div class="choice ${c===chosen?'chosen':''} ${graded&&c===q.answer?'good':graded&&chosen===c?'bad':''}" data-choose="${c}"><button class="letter" aria-label="第 ${q.n} 题选 ${c}" aria-pressed="${c===chosen}">${c}</button>${seg(s,'o'+q.n+c,'ctext')}</div>`;}).join('')}${graded?`<p class="feedback ${ok?'':'wrong'}">${ok?'✓ 答对了':`× ${chosen?'你的答案 '+chosen:'未作答'}`}　参考答案 ${q.answer}</p>${q.note?`<p class="note">${esc(q.note)}</p>`:''}`:''}</div>`;
    }).join('');
    updateCount();
}
function updateCount(){
    const r=record();$('#count').textContent=`已答 ${Object.keys(r.draft).length} / 5`;
    $('#submit').textContent=r.graded?'重新练习':'交卷批改';
}
function choose(row){
    const r=record();if(r.graded)return;
    const question=row.closest('.question'),n=question.dataset.n;
    r.draft[n]=row.dataset.choose;save('attempts',records);
    question.querySelectorAll('.choice').forEach(el=>{el.classList.toggle('chosen',el===row);el.querySelector('button').setAttribute('aria-pressed',String(el===row));});updateCount();
}
function submit(){
    const r=record();
    if(r.graded){dialog('重新练习本篇？','重做后将收起译文并锁定翻译。重新交卷前，总览会保留上次成绩。','开始重做',()=>{r.draft={};r.graded=false;save('attempts',records);openPaper(year,pos);$('#article').scrollTop=0;$('#questions').scrollTop=0;});return;}
    const missing=5-Object.keys(r.draft).length;
    const grade=()=>{closePopup();r.graded=true;r.result={score:current().qs.filter(q=>r.draft[q.n]===q.answer).length};save('attempts',records);drawQuestions();updateTranslationAccess();$('#questions').scrollTo({top:0,behavior:'smooth'});};
    if(missing)dialog(`还有 ${missing} 道题未作答`,'交卷后，未作答的题目按错误计入本篇成绩。','确认交卷',grade);
    else grade();
}
function closeDialog(){overlay.hidden=true;overlay.innerHTML='';modalOk=null;}
function dialog(title,desc,ok,fn,input=false){
    overlay.hidden=false;
    overlay.innerHTML=`<div class="dialog" role="dialog" aria-modal="true"><h2>${esc(title)}</h2><p>${esc(desc)}</p>${input?'<input id="access" type="password" autocomplete="off" autocapitalize="characters" placeholder="输入 DeepSeek API Key"><p id="accessError" class="error" hidden></p>':''}<div class="controls"><button class="action" id="cancel">取消</button><button class="action primary" id="ok">${esc(ok)}</button></div></div>`;
    modalOk=fn;$('#cancel').onclick=closeDialog;$('#ok').onclick=()=>{const action=modalOk;if(!input)closeDialog();action();};
}
function setup(after){
    dialog('启用语境翻译','输入你自己的 DeepSeek API Key。密钥由本机 Android 密钥库加密保护，翻译请求直接发送至 DeepSeek。','启用',()=>{
        const value=$('#access').value.trim();
        if(Tablet.activate(value)){closeDialog();if(after)after();Vocabulary.upgrade();}
        else{const e=$('#accessError');e.hidden=false;e.textContent='请检查 API Key 的格式后重试。';}
    },true);
}
const active=new Map(), callbacks=new Map();let sequence=0;
window.translationResult=(id,result,error)=>{const cb=callbacks.get(id);if(!cb)return;callbacks.delete(id);error?cb.reject(new Error(error)):cb.resolve(result);};
function request(key,src,isFull){
    if(!canTranslate())return Promise.reject(new Error('本次交卷后可翻译。'));
    return cachedRequest(key,src,isFull);
}
function cachedRequest(key,src,isFull){
    const saved=Tablet.cached(key);if(saved)return Promise.resolve(saved);
    if(active.has(key))return active.get(key);
    if(!Tablet.enabled())return Promise.reject(new Error('请先输入 API Key。'));
    const id=++sequence;
    const promise=new Promise((resolve,reject)=>{callbacks.set(id,{resolve,reject});Tablet.request(id,key,JSON.stringify(src),isFull);}).finally(()=>active.delete(key));
    active.set(key,promise);return promise;
}
const prefix=()=>`paper-v1:${recKey()}:`;
function full(){return request(prefix()+'article',current().paras,true).then(JSON.parse);}
async function toggleChinese(){
    if(!canTranslate())return;
    if(showChinese){showChinese=false;document.querySelectorAll('.translated').forEach(n=>n.remove());$('#bilingual').textContent='对照译文';return;}
    if(!Tablet.enabled()&&!Tablet.cached(prefix()+'article')){setup(toggleChinese);return;}
    const key=recKey(),btn=$('#bilingual');btn.disabled=true;btn.textContent='翻译中…';
    try{const zh=await full();if(!canTranslate()||key!==recKey()||!btn.isConnected)return;
        $('#article').querySelectorAll('.paragraph').forEach((p,i)=>{const d=document.createElement('p');d.className='translated';d.textContent=zh[i];p.after(d);});showChinese=true;btn.textContent='收起译文';
    }catch(e){if(btn.isConnected){btn.textContent='重试译文';dialog('全文翻译未完成',e.message,'重试',toggleChinese);}}
    finally{if(btn.isConnected)btn.disabled=!canTranslate();}
}
function closePopup(){transVersion++;popup.hidden=true;if(window.clearMarks)clearMarks();}
async function showWordEntry(selected, segment, word, payload, oldKey, version){
    const matches=Array.from(segment.querySelectorAll('.w')).filter(w=>w.textContent.toLowerCase()===selected.toLowerCase());
    payload.occurrence=Math.max(1,matches.indexOf(word)+1);
    const location=JSON.stringify([oldKey,payload.occurrence]),key='dictionary-v3:'+location;
    const headline=popup.querySelector('.word-meaning'),body=popup.querySelector('.transbody');
    function display(entry,meaning,pos){
        const gloss=Vocabulary.contextGloss(meaning,pos);
        headline.textContent=gloss.label;
        body.innerHTML=`<div class="word-lemma"><span>原形　<b lang="en">${esc(entry.lemma)}</b></span></div>${Vocabulary.sensesHtml(entry.senses,[gloss])}`;
        Vocabulary.offer(body.querySelector('.word-lemma'),entry,meaning);
    }
    let previous=false;
    if(!Tablet.cached(key)){
        const oldEntry=Tablet.cached('dictionary-v2:'+location);
        if(oldEntry){
            const entry=JSON.parse(oldEntry),first=entry.senses[0];
            display(entry,first.definitions[0],first.pos);previous=true;
        }else if(matches.length===1){
            const meaning=Tablet.cached(oldKey);
            if(meaning){
                payload.previousMeaning=meaning;
                headline.textContent=Vocabulary.contextGloss(meaning).label;
                const json=Tablet.cached('dictionary-v1:'+JSON.stringify([selected,payload.context,meaning]));
                if(json){
                    const entry=JSON.parse(json),group=entry.senses.find(g=>g.definitions.includes(meaning));
                    display(entry,meaning,group?.pos);previous=true;
                }
            }
        }
    }
    let entry;
    try{entry=JSON.parse(await request(key,payload,false));}
    catch(e){if(previous)return;throw e;}
    if(version===transVersion&&canTranslate())display(entry,entry.contextMeaning,entry.contextPos);
}
async function lookup(selected,segments,pane,word=null){
    if(!canTranslate())return;
    const version=++transVersion, g=current(), key=prefix(),context=segments.map(s=>s.textContent.trim());
    const ids=segments.map(s=>s.dataset.seg);
    const single=segments.length===1&&selected.match(tokenPattern)?.[0]===selected&&/\p{L}/u.test(selected);
    popup.hidden=false;popup.className=pane.id==='article'?'right':'';
    const heading=single?'<strong class="word-meaning">正在查词…</strong>':'<small>语境翻译 · DeepSeek</small>';
    popup.innerHTML=`<div class="popuphead">${heading}<button class="xbtn" aria-label="关闭翻译">×</button></div>${single?'':`<div class="phrase">${esc(selected)}</div>`}<div class="transbody">${single?'正在获取原形和释义…':'正在获取译文…'}</div>`;
    popup.scrollTop=0;
    popup.querySelector('.xbtn').onclick=closePopup;
    const run=()=>lookup(selected,segments,pane,word);
    try{
        const raw=Tablet.cached(key+'article'), refs=raw?JSON.parse(raw):null;
        const paras=ids.every(id=>/^p\d+$/.test(id));
        const numbers=paras?ids.map(id=>+id.slice(1)):[];
        const norm=s=>s.replace(/[\s\p{P}]/gu,'').toLowerCase();
        let translated;
        if(!single&&paras&&norm(context.join(' '))===norm(selected)){
            const paragraphs=refs||await full();
            translated=numbers.map(i=>paragraphs[i]).join('\n');
        }else{
            const payload={selected,context:context.join('\n')};
            if(refs&&paras)payload.reference=numbers.map(i=>refs[i]).join('\n');
            if(!paras){const q=g.qs.find(q=>ids.some(id=>id.startsWith('q'+q.n)||id.startsWith('o'+q.n)));if(q)payload.question=q.stem;}
            const oldKey=key+JSON.stringify([ids,selected]);
            if(single){await showWordEntry(selected,segments[0],word,payload,oldKey,version);return;}
            translated=await request(oldKey,payload,false);
        }
        if(version===transVersion)popup.querySelector('.transbody').textContent=translated;
    }catch(e){if(version!==transVersion)return;
        const headline=popup.querySelector('.word-meaning');
        if(headline?.textContent==='正在查词…')headline.textContent=selected;
        popup.querySelector('.transbody').innerHTML=`${esc(e.message)}<br><button class="action">${Tablet.enabled()?'重新获取':'启用翻译'}</button>`;
        popup.querySelector('.action').onclick=()=>Tablet.enabled()?run():setup(run);
    }
}

app.addEventListener('click',e=>{
    const n=e.target.closest('[data-nav]');if(n){home(n.dataset.nav);return;}
    const y=e.target.closest('[data-year]');if(y){const yr=+y.dataset.year;openPaper(yr,yearly[yr]||0);return;}
    const t=e.target.closest('[data-tab]');if(t&&+t.dataset.tab!==pos){openPaper(year,+t.dataset.tab);return;}
    if(page!=='reader')return;
    const row=e.target.closest('.choice'),word=e.target.closest('.w');
    if(word){wordTap(word,row);return;}
    if(row){closePopup();choose(row);}
});
window.backAction=()=>{
    if(!overlay.hidden){closeDialog();return true;}
    if(!popup.hidden){closePopup();return true;}
    if(page==='words'&&Vocabulary.back())return true;
    if(page!=='archive'){home();return true;}
    return false;
};
window.refreshUpdateStatus=()=>{
    const status=$('#updateStatus');
    if(status)status.textContent=Updates.status();
};
home();



