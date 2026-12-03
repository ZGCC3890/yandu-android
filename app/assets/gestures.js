'use strict';
(()=>{
    let sel=null,hold=0,tracking=null,blockClickUntil=0,drag=null,frame=0;
    const handles=['start','end'].map(side=>{
        const h=document.createElement('span');h.className='handle '+side;h.dataset.handle=side;h.hidden=true;document.body.append(h);return h;
    });
    function cancelHold(){clearTimeout(hold);hold=0;}
    function clear(){
        blockClickUntil=0;
        cancelHold();cancelAnimationFrame(frame);frame=0;drag=null;tracking=null;
        if(sel){for(const w of sel.marked)w.classList.remove('sel');sel=null;}
        handles.forEach(h=>h.hidden=true);
    }
    function place(){
        if(!sel||!sel.handles){handles.forEach(h=>h.hidden=true);return;}
        const bounds=sel.pane.getBoundingClientRect();
        [Math.min(sel.a,sel.b),Math.max(sel.a,sel.b)].forEach((index,i)=>{
            const rects=sel.words[index].getClientRects(),h=handles[i];
            const r=rects[i?rects.length-1:0];
            if(!r){h.hidden=true;return;}
            h.hidden=r.bottom<=bounds.top||r.bottom>bounds.bottom-4;
            h.style.left=(i?r.right:r.left-17)+'px';h.style.top=(r.bottom-1)+'px';
        });
    }
    function mark(){
        const [a,b]=[Math.min(sel.a,sel.b),Math.max(sel.a,sel.b)],now=new Set(sel.words.slice(a,b+1));
        for(const w of sel.marked)if(!now.has(w))w.classList.remove('sel');
        for(const w of now)if(!sel.marked.has(w))w.classList.add('sel');
        sel.marked=now;place();
    }
    function start(word,withHandles,annotating=false){
        closePopup();
        const pane=word.closest('.scrollpane'),words=Array.from(pane.querySelectorAll('.w'));
        const idx=words.indexOf(word);
        sel={pane,words,a:idx,b:idx,marked:new Set(),handles:withHandles,annotating};
        mark();
    }
    function finish(){
        if(!sel)return;
        const picked=Array.from(sel.marked);
        if(sel.annotating){
            if(sel.a!==sel.b&&!canTranslate())toggleWordMarks(picked);
            clear();
            return;
        }
        const segments=[...new Set(picked.map(w=>w.closest('.segment')))];
        const parts=segments.map(s=>{
            const group=picked.filter(w=>w.closest('.segment')===s),range=document.createRange();
            range.setStartBefore(group[0]);range.setEndAfter(group[group.length-1]);
            return range.toString();
        });
        lookup(parts.join('\n'),segments,sel.pane,picked.length===1?picked[0]:null);
    }
    window.clearMarks=clear;
    window.singleWord=word=>{start(word,false);finish();};
    function locate(x,y){
        if(!sel)return -1;
        const box=sel.pane.getBoundingClientRect();
        x=Math.max(box.left+3,Math.min(box.right-4,x));y=Math.max(box.top+3,Math.min(box.bottom-4,y));
        const elem=document.elementFromPoint(x,y),word=elem?.closest('.w');
        if(word&&sel.pane.contains(word))return sel.words.indexOf(word);
        const range=document.caretRangeFromPoint(x,y);
        const n=range?.startContainer;
        if(!n)return -1;
        const parent=n.nodeType===3?n.parentElement:n;
        const enclosing=parent.closest('.w');
        if(enclosing&&sel.pane.contains(enclosing))return sel.words.indexOf(enclosing);
        if(!parent.closest('.segment'))return -1;
        const next=n.nextSibling?.closest?.('.w')||n.previousSibling?.closest?.('.w');
        return next?sel.words.indexOf(next):-1;
    }
    function extend(){
        if(!sel||!drag)return;
        const index=locate(drag.x,drag.y);
        if(index>=0&&sel.b!==index){sel.b=index;mark();}
    }
    function scrollFrame(){
        if(!sel||!drag)return;
        const bounds=sel.pane.getBoundingClientRect();
        const dy=drag.y<bounds.top+30?-7:drag.y>bounds.bottom-30?7:0;
        if(dy&&drag.moved){sel.pane.scrollTop+=dy;extend();place();}
        frame=requestAnimationFrame(scrollFrame);
    }
    function beginDrag(x,y){drag={x,y};frame=requestAnimationFrame(scrollFrame);}
    function startRange(point){
        settleWordTap(false);
        const annotating=!canTranslate();
        start(point.word,!annotating,annotating);
        beginDrag(point.x,point.y);
    }
    document.addEventListener('touchstart',e=>{
        blockClickUntil=0;
        if(e.touches.length!==1){clear();return;}
        const touch=e.touches[0],h=e.target.closest('.handle');
        if(h&&sel){
            e.preventDefault();transVersion++;popup.hidden=true;
            const low=Math.min(sel.a,sel.b),high=Math.max(sel.a,sel.b);
            sel.a=h===handles[0]?high:low;sel.b=h===handles[0]?low:high;
            beginDrag(touch.clientX,touch.clientY);return;
        }
        const word=e.target.closest('.w');if(!word)return;
        cancelHold();tracking={word,x:touch.clientX,y:touch.clientY};
        const pt=tracking;
        hold=setTimeout(()=>startRange(pt),410);
    },{passive:false});
    document.addEventListener('touchmove',e=>{
        const t=e.touches[0];if(!t)return;
        if(tracking&&!drag){
            const dx=Math.abs(t.clientX-tracking.x),dy=Math.abs(t.clientY-tracking.y);
            if(!canTranslate()&&dx>=8&&dx>dy*1.25)startRange(tracking);
            else if(Math.hypot(dx,dy)>8){cancelHold();tracking=null;}
        }
        if(drag){
            if(e.cancelable)e.preventDefault();
            drag.moved=true;
            drag.x=t.clientX;drag.y=t.clientY;extend();
        }
    },{passive:false});
    document.addEventListener('touchend',e=>{
        cancelHold();tracking=null;
        if(drag){
            if(e.cancelable)e.preventDefault();
            const end=e.changedTouches[0];
            if(end&&drag.moved){drag.x=end.clientX;drag.y=end.clientY;extend();}
            cancelAnimationFrame(frame);drag=null;finish();blockClickUntil=performance.now()+350;
        }
    },{passive:false});
    document.addEventListener('touchcancel',clear);
    document.addEventListener('contextmenu',e=>{if(e.target.closest('.scrollpane'))e.preventDefault();});
    document.addEventListener('click',e=>{if(performance.now()<blockClickUntil&&e.target.closest('.scrollpane')){e.stopImmediatePropagation();e.preventDefault();}},true);
    document.addEventListener('scroll',place,true);
    window.addEventListener('resize',place);
})();

