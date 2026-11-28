'use strict';
(()=>{
    let sel=null,hold=0,tracking=null,blockClickUntil=0,drag=null,frame=0;
    let examTouchStart=null;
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
            const r=sel.words[index].getBoundingClientRect(),h=handles[i];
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
    function start(word,withHandles){
        closePopup();
        const pane=word.closest('.scrollpane'),words=Array.from(pane.querySelectorAll('.w'));
        const idx=words.indexOf(word);
        sel={pane,words,a:idx,b:idx,marked:new Set(),handles:withHandles};
        mark();
    }
    function finish(){
        if(!sel)return;
        const picked=Array.from(sel.marked),segments=[...new Set(picked.map(w=>w.closest('.segment')))];
        const parts=segments.map(s=>{
            const group=picked.filter(w=>w.closest('.segment')===s),range=document.createRange();
            range.setStartBefore(group[0]);range.setEndAfter(group[group.length-1]);
            return range.toString();
        });
        lookup(parts.join('\n'),segments,sel.pane);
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
        if(dy){sel.pane.scrollTop+=dy;extend();place();}
        frame=requestAnimationFrame(scrollFrame);
    }
    function beginDrag(x,y){drag={x,y};frame=requestAnimationFrame(scrollFrame);}
    document.addEventListener('touchstart',e=>{
        examTouchStart=null;
        blockClickUntil=0;
        if(e.touches.length!==1){cancelHold();return;}
        const touch=e.touches[0],h=e.target.closest('.handle');
        if(h&&sel){
            e.preventDefault();transVersion++;popup.hidden=true;
            const low=Math.min(sel.a,sel.b),high=Math.max(sel.a,sel.b);
            sel.a=h===handles[0]?high:low;sel.b=h===handles[0]?low:high;
            beginDrag(touch.clientX,touch.clientY);return;
        }
        const word=e.target.closest('.w');if(!word)return;
        if(!canTranslate()){examTouchStart=performance.now();return;}
        cancelHold();tracking={x:touch.clientX,y:touch.clientY};
        const pt=tracking;
        hold=setTimeout(()=>{start(word,true);beginDrag(pt.x,pt.y);},410);
    },{passive:false});
    document.addEventListener('touchmove',e=>{
        const t=e.touches[0];if(!t)return;
        if(drag){e.preventDefault();drag.x=t.clientX;drag.y=t.clientY;extend();return;}
        if(tracking&&Math.hypot(t.clientX-tracking.x,t.clientY-tracking.y)>8){cancelHold();tracking=null;}
    },{passive:false});
    document.addEventListener('touchend',e=>{
        if(examTouchStart!==null){
            if(performance.now()-examTouchStart>=410&&e.cancelable)e.preventDefault();
            examTouchStart=null;
        }
        cancelHold();tracking=null;
        if(drag){e.preventDefault();cancelAnimationFrame(frame);drag=null;blockClickUntil=performance.now()+350;finish();}
    },{passive:false});
    document.addEventListener('touchcancel',()=>{examTouchStart=null;if(drag)clear();else cancelHold();});
    document.addEventListener('contextmenu',e=>{if(e.target.closest('.scrollpane'))e.preventDefault();});
    document.addEventListener('click',e=>{if(performance.now()<blockClickUntil&&e.target.closest('.scrollpane')){e.stopImmediatePropagation();e.preventDefault();}},true);
    document.addEventListener('scroll',place,true);
    window.addEventListener('resize',place);
})();

