export function getWaveformHTML(): string {
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
        *{box-sizing:border-box}
        html,body{height:100%;overscroll-behavior:none}
        body{margin:0;padding:0;background:#1e1e1e;color:#c8c8c8;font:12px "Segoe UI","Microsoft YaHei",Consolas,monospace;overflow:hidden;display:flex;flex-direction:column;height:100vh}
        #toolbar{display:flex;flex-direction:column;gap:5px;padding:5px 7px 6px;background:linear-gradient(180deg,#29292c,#232326);border-bottom:1px solid #3a3a3e;flex-shrink:0;position:relative;z-index:20}
        .toolbar-row{display:flex;align-items:center;gap:5px;min-width:0}
        .channels-row{min-height:25px}
        #varlist{display:flex;align-items:center;gap:5px;flex:1 1 auto;min-width:0;overflow-x:auto;overflow-y:hidden;white-space:nowrap;scrollbar-width:thin;scrollbar-color:#555 transparent;padding:1px 0 2px}
        #varlist::-webkit-scrollbar{height:4px}
        #varlist::-webkit-scrollbar-thumb{background:#555;border-radius:2px}
        #varlist:empty{display:none}
        #hint{flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#888;font-size:11px}
        #controlsRow{flex-wrap:wrap;align-items:center;gap:5px}
        .tool-group{display:flex;align-items:center;gap:4px;height:26px;padding:0 5px;background:#2d2d31;border:1px solid #3e3e43;border-radius:5px;flex:0 0 auto}
        .lbl{color:#999;font-size:10px;white-space:nowrap}
        #toolbar button{height:22px;min-width:28px;background:#38383d;color:#d0d0d0;border:1px solid #505057;padding:0 8px;cursor:pointer;font:11px "Segoe UI","Microsoft YaHei",Consolas,monospace;border-radius:4px;white-space:nowrap}
        #toolbar button:hover{background:#48484f;border-color:#686870}
        #toolbar button:active{background:#252529}
        #toolbar button.ac{background:#0b5d91;border-color:#147bb8;color:#fff}
        #toolbar button.icon{width:26px;min-width:26px;padding:0}
        #toolbar select,#toolbar input{flex:0 0 auto;height:22px;background:#202023;color:#d0d0d0;border:1px solid #505057;border-radius:4px;font:11px Consolas,monospace}
        #toolbar select{padding:0 4px}
        #win{width:62px;text-align:right;padding:0 5px}
        #win:focus,#toolbar select:focus{outline:1px solid #147bb8;border-color:#147bb8}
        .chip{display:flex;align-items:center;gap:5px;height:23px;max-width:290px;background:#313136;padding:0 6px 0 5px;border:1px solid #45454b;border-left:3px solid var(--chip-color,#888);border-radius:4px;font-size:11px;cursor:pointer;user-select:none;flex:0 0 auto;white-space:nowrap}
        .chip:hover{background:#3b3b41;border-color:#606068;border-left-color:var(--chip-color,#888)}
        .chip.off{opacity:0.35}
        #toolbar .chip .color{width:14px;height:14px;min-width:14px;padding:0;border:1px solid rgba(255,255,255,.35);border-radius:50%;background:transparent;cursor:pointer;overflow:hidden;flex-shrink:0}
        #toolbar .chip .color:hover{border-color:#fff;box-shadow:0 0 0 1px rgba(255,255,255,.18)}
        #toolbar .chip .color::-webkit-color-swatch-wrapper{padding:0}
        #toolbar .chip .color::-webkit-color-swatch{border:0;border-radius:50%}
        .chip .name{max-width:190px;overflow:hidden;text-overflow:ellipsis;color:#ddd}
        .chip .val{color:#9cdcfe;font-size:10px;display:inline-block;width:52px;overflow:hidden;text-align:right;font-variant-numeric:tabular-nums}
        .chip .rm{cursor:pointer;margin-left:1px;opacity:0.4;font-weight:bold;line-height:1}
        .chip .rm:hover{opacity:1;color:#ff6b6b}
        .status-group{display:flex;align-items:center;gap:9px;margin-left:auto;min-width:0;color:#888;font-size:10px;white-space:nowrap;padding:0 2px}
        #xinfo,#yinfo,#info{display:inline-block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
        #xinfo{min-width:58px}
        #yinfo{min-width:135px;max-width:205px}
        #info{width:78px;text-align:right}
        #moreWrap{position:relative;flex:0 0 auto}
        #moreMenu{display:none;position:absolute;right:0;top:29px;min-width:156px;padding:4px;background:#2c2c31;border:1px solid #55555d;border-radius:6px;box-shadow:0 8px 24px rgba(0,0,0,.45);z-index:100}
        #moreMenu.open{display:flex;flex-direction:column;gap:2px}
        #moreMenu button{width:100%;height:26px;text-align:left;border-color:transparent;background:transparent;padding:0 8px}
        #moreMenu button:hover{background:#414148;border-color:#56565e}
        #moreMenu .danger:hover{background:#5a2929;border-color:#874040;color:#ffd3d3}
        @media(max-width:560px){
            #toolbar{padding:4px 6px 5px;gap:4px}
            .status-group{gap:6px}
            #info{display:none}
            #yinfo{max-width:150px}
        }
        canvas{flex:1;display:block;width:100%;min-height:0;cursor:crosshair;touch-action:none}
    </style></head><body>
    <div id="toolbar">
        <div class="toolbar-row channels-row">
            <div id="varlist"></div>
            <span id="hint" title="图内滚轮以光标为锚点同时缩放 X/Y；X 轴区域只缩放 X；Y 轴区域只缩放 Y；Shift=仅X，Ctrl=仅Y">图内=光标锚点X+Y　X轴=仅X　Y轴=仅Y　点击色点改颜色　点击通道=暂停推送</span>
        </div>
        <div id="controlsRow" class="toolbar-row">
            <div class="tool-group">
                <span class="lbl">窗口</span><input id="win" type="number" value="2000" min="20" step="100" title="时间窗宽度(ms)，即 X 缩放级别">
            </div>
            <div class="tool-group">
                <span class="lbl">刷新</span><select id="ref" title="波形刷新间隔(ms)"><option value="16">16ms</option><option value="33" selected>33ms</option><option value="50">50ms</option><option value="100">100ms</option><option value="200">200ms</option><option value="500">500ms</option></select>
            </div>
            <div class="tool-group">
                <button id="pauseBtn" class="icon" onclick="togglePause()" title="暂停/继续">⏸</button>
                <button class="icon" onclick="zoomReset()" title="复位（X 自动跟随 + Y 自动缩放）">↺</button>
                <button id="scaleBtn" class="ac" onclick="toggleAutoScale()" title="Y 轴自动缩放">Y自动</button>
                <button id="scrollBtn" class="ac" onclick="toggleAutoScroll()" title="自动跟随最新数据">跟随</button>
            </div>
            <div class="tool-group">
                <select id="ysrc" title="Y 自动取样范围"><option value="visible">Y:可见</option><option value="all" selected>Y:全量</option></select>
            </div>
            <div class="tool-group">
                <button id="cursorBtn" onclick="toggleMeasureCursors()" title="显示/隐藏测量游标">游标</button>
            </div>
            <div class="status-group">
                <span id="xinfo"></span>
                <span id="yinfo"></span>
                <span id="info"></span>
            </div>
            <div id="moreWrap">
                <button id="moreBtn" class="icon" onclick="toggleMoreMenu(event)" title="更多操作">⋯</button>
                <div id="moreMenu" role="menu">
                    <button onclick="exportCSV();closeMoreMenu()">⬇ 导出 CSV</button>
                    <button onclick="clearTimeline();closeMoreMenu()">清时间轴</button>
                    <button class="danger" onclick="clearAllWaveforms();closeMoreMenu()">清全部通道</button>
                    <button onclick="clearMarkers();closeMoreMenu()">清除标记</button>
                </div>
            </div>
        </div>
    </div>
    <canvas id="c" title="图内滚轮：以光标为锚点同时缩放 X/Y；X 轴区域：仅缩放 X；Y 轴区域：仅缩放 Y"></canvas>
    <script>
    // SerialWork 风格通道配色：QColor::fromHsv(i*360/16, 240, 210)
    const colors=["#d20c0c","#d2550c","#d2a10c","#bbd20c","#6fd20c","#27d20c","#0cd23e","#0cd286","#0cd2d2","#0c8ad2","#0c3ed2","#230cd2","#6f0cd2","#b80cd2","#d20ca1","#d20c58"];
    let channelColors={};
    let varNames=[], timeSeries={}, values={};
    let visFlags={}, lastVals={};
    let latestT=-Infinity;
    let autoScroll=true, autoScale=true;
    let viewW=2000;              // 当前时间窗宽度（X 缩放级别，跟随/非跟随共用）
    let baselineRatio=1.0;       // 跟随锚点：最新数据在视窗中的相对位置 0~1（SerialWork baselineRatio）
    let viewLeft=-1;             // 非跟随模式下的左边界
    // 手动 Y 轴范围（autoScale 关闭时生效；null 表示尚未手动设定）
    let viewVMin=null, viewVMax=null;
    let yRangeSource='all';      // Y 自动取样范围: 'all' 整个缓冲(默认，缩放X时Y不跳) | 'visible' 可见窗口
    let dataVersion=0, allRangeVersion=-1, allVMin=null, allVMax=null;
    let dragging=false, dragStartX=0, dragStartY=0, dragStartLeft=0, dragStartVMin=null, dragStartVMax=null;
    let cursorX=-1, cursorY=-1;
    let axisHover='';
    let paused=false;
    let renderPending=false;
    let markers=[];
    let measureCursorsVisible=false;
    let measure={x1:0.25,x2:0.75,y1:0.35,y2:0.65};
    let cursorDrag=null;
    let chipsKey='';
    let chipRefs=new Map();
    let pps=0, rttLost=0, statsSeenAt=0;
    let lastDataTime='';

    function channelColor(name){
        const custom=channelColors[name];
        if(custom)return custom;
        const idx=varNames.indexOf(name);
        return colors[(idx<0?0:idx)%colors.length];
    }
    function applyChannelColor(name,color,persist){
        if(!/^#[0-9a-fA-F]{6}$/.test(color))return;
        channelColors[name]=color.toLowerCase();
        const ref=chipRefs.get(name);
        if(ref){
            ref.el.style.setProperty('--chip-color',channelColors[name]);
            if(ref.color&&ref.color.value!==channelColors[name])ref.color.value=channelColors[name];
        }
        requestDraw();
        if(persist)vscode.postMessage({type:'setColor',name:name,color:channelColors[name]});
    }

    function resize(){
        const c=document.getElementById('c'),dpr=window.devicePixelRatio||1;
        const cw=c.clientWidth||window.innerWidth, ch=c.clientHeight||(window.innerHeight-40);
        c.width=Math.round(cw*dpr);c.height=Math.round(ch*dpr);
        const ctx=c.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);
        requestDraw();
    }
    window.onresize=resize;resize();
    if(window.ResizeObserver){
        new ResizeObserver(resize).observe(document.getElementById('c'));
    }

    function canvasPoint(e){
        const c=document.getElementById('c'),r=c.getBoundingClientRect();
        const tr=c.getContext('2d').getTransform();
        const sx=Math.abs(tr.a)||1,sy=Math.abs(tr.d)||1;
        return {
            x:(e.clientX-r.left)*(c.width/(r.width||1))/sx,
            y:(e.clientY-r.top)*(c.height/(r.height||1))/sy
        };
    }

    function plotBounds(){
        const c=document.getElementById('c');
        const w=c.clientWidth||window.innerWidth,h=c.clientHeight||(window.innerHeight-40);
        const pl=55,pr=w-15,pt=10,pb=h-30;
        return {w:w,h:h,pl:pl,pr:pr,pt:pt,pb:pb,pw:pr-pl,ph:pb-pt};
    }
    function axisZone(p,b){
        if(p.x>=b.pl&&p.x<=b.pr&&p.y>b.pb)return 'x';
        if(p.x<b.pl&&p.y>=b.pt&&p.y<=b.pb)return 'y';
        return '';
    }

    // 渲染节流（SerialWork 的 m_renderTimer + m_needReplot 思路）
    function requestDraw() {
        if (!renderPending) {
            renderPending = true;
            requestAnimationFrame(function(){ renderPending=false; draw(); });
        }
    }

    function lowerBound(arr,val){let lo=0,hi=arr.length;while(lo<hi){const mid=(lo+hi)>>1;if(arr[mid]<val)lo=mid+1;else hi=mid;}return lo;}
    function upperBound(arr,val){let lo=0,hi=arr.length;while(lo<hi){const mid=(lo+hi)>>1;if(arr[mid]<=val)lo=mid+1;else hi=mid;}return lo;}

    function fmtMs(ms){
        if(!isFinite(ms)) return '';
        const value=Math.abs(ms);
        if(value<10) return ms.toFixed(2)+'ms';
        if(value<100) return ms.toFixed(1)+'ms';
        return Math.round(ms)+'ms';
    }

    function draw(){
        const c=document.getElementById('c'),ctx=c.getContext('2d');
        // 使用 CSS 像素坐标（context 已做 dpr 变换），避免 HiDPI 错位
        const w=c.clientWidth||window.innerWidth, h=c.clientHeight||(window.innerHeight-40);
        ctx.fillStyle='#1e1e1e';ctx.fillRect(0,0,w,h);
        if(varNames.length===0){ctx.fillStyle='#555';ctx.fillText('右键树视图变量 → Add to Waveform',20,h/2);return;}

        const vis=varNames.filter(function(n){return visFlags[n]!==false;});
        if(vis.length===0){ctx.fillStyle='#555';ctx.fillText('全部通道已隐藏（点击通道标签恢复）',20,h/2);return;}

        latestT=-Infinity;
        for(let vi=0;vi<vis.length;vi++){const ts=timeSeries[vis[vi]];if(ts&&ts.length)latestT=Math.max(latestT,ts[ts.length-1]);}
        if(!isFinite(latestT)||latestT===-Infinity){ctx.fillStyle='#555';ctx.fillText('等待数据...',20,30);return;}

        // 显示窗口与缩放/拖拽/标记共用同一份计算（winRange），
        // 保证「看到的窗口」和「缩放的基准窗口」完全一致，否则滚动时画面会跳
        const win=winRange();
        const tLeft=win.tLeft,tRight=win.tRight;
        if(tRight<=tLeft)return;

        // Y 范围：手动范围（viewVMin/viewVMax）优先，否则按可见通道自动缩放 5% 边距
        const yr=viewRange(tLeft,tRight);
        if(!yr){ctx.fillStyle='#555';ctx.fillText('等待数据...',20,30);return;}
        const vmin=yr.min,vmax=yr.max;
        updateXInfo(tRight-tLeft);
        updateYInfo(vmin,vmax);

        const pl=55,pr=w-15,pt=10,pb=h-30,pw=pr-pl,ph=pb-pt;
        const X=function(t){return pl+pw*((t-tLeft)/(tRight-tLeft));};
        const Y=function(v){return pt+ph*(1-(v-vmin)/(vmax-vmin));};

        // 网格与坐标（SerialWork 深色主题：网格 #3c3c3c，文字 #c8c8c8）
        ctx.strokeStyle='#3c3c3c';ctx.lineWidth=1;ctx.fillStyle='#c8c8c8';ctx.font='10px Consolas,monospace';
        for(let i=0;i<=4;i++){
            const y=pt+(ph/4)*i;
            ctx.beginPath();ctx.moveTo(pl,y);ctx.lineTo(pr,y);ctx.stroke();
            ctx.fillText((vmax-(vmax-vmin)*i/4).toFixed(1),2,y+3);
        }
        // X 轴刻度：绝对时间 + 1/2/5×10^k 步长，网格线随数据一起滚动
        // （旧实现把刻度写成"相对左边界"的偏移，所以波形在动、X 轴却纹丝不动）
        const xspan=tRight-tLeft;
        if(xspan>0){
            const rawStep=xspan/6;
            const mag=Math.pow(10,Math.floor(Math.log10(rawStep)));
            const nm=rawStep/mag;
            const xstep=(nm<=1?1:nm<=2?2:nm<=5?5:10)*mag;
            const useSec=xstep>=1000;
            const kUnit=useSec?0.001:1;
            const dec=useSec?(xstep>=10000?0:1):(xstep>=1?0:(xstep>=0.1?1:2));
            const first=Math.ceil(tLeft/xstep)*xstep;
            for(let k=0;k<300;k++){
                const t=first+k*xstep;
                if(t>tRight+1e-9)break;
                const x=X(t);
                ctx.beginPath();ctx.moveTo(x,pt);ctx.lineTo(x,pb);ctx.stroke();
                ctx.fillText((t*kUnit).toFixed(dec)+(useSec?'s':'ms'),x-14,pb+12);
            }
        }
        ctx.fillStyle='#888';ctx.fillText('时间',w/2-12,h-4);

        // 通道曲线
        const GAP_MS=200;
        for(let vi=0;vi<vis.length;vi++){
            const name=vis[vi],d=values[name],ts=timeSeries[name];
            if(!d||!ts||d.length<2)continue;
            const color=channelColor(name);
            ctx.strokeStyle=color;ctx.lineWidth=1.5;ctx.beginPath();
            let first=true,lastT=0;
            const s=lowerBound(ts,tLeft),e=upperBound(ts,tRight);
            for(let i=s;i<e;i++){
                const x=X(ts[i]),y=Y(d[i]);
                if(first||ts[i]-lastT>GAP_MS){ctx.moveTo(x,y);first=false;}else{ctx.lineTo(x,y);}
                lastT=ts[i];
            }
            ctx.stroke();
        }

        // 示波器测量游标：X1/X2 测时间，Y1/Y2 测幅值
        if(measureCursorsVisible){
            const cx1=pl+pw*measure.x1,cx2=pl+pw*measure.x2;
            const cy1=pt+ph*measure.y1,cy2=pt+ph*measure.y2;
            ctx.save();ctx.lineWidth=1;ctx.setLineDash([8,4]);
            ctx.strokeStyle='rgba(34,211,238,0.95)';
            ctx.beginPath();ctx.moveTo(cx1,pt);ctx.lineTo(cx1,pb);ctx.stroke();
            ctx.beginPath();ctx.moveTo(cx2,pt);ctx.lineTo(cx2,pb);ctx.stroke();
            ctx.strokeStyle='rgba(245,158,11,0.95)';
            ctx.beginPath();ctx.moveTo(pl,cy1);ctx.lineTo(pr,cy1);ctx.stroke();
            ctx.beginPath();ctx.moveTo(pl,cy2);ctx.lineTo(pr,cy2);ctx.stroke();
            ctx.setLineDash([]);

            const t1=tLeft+measure.x1*(tRight-tLeft);
            const t2=tLeft+measure.x2*(tRight-tLeft);
            const v1=vmax-measure.y1*(vmax-vmin);
            const v2=vmax-measure.y2*(vmax-vmin);
            const dt=Math.abs(t2-t1),dv=Math.abs(v2-v1);

            ctx.font='10px Consolas,monospace';
            ctx.fillStyle='rgba(20,30,34,0.94)';
            ctx.strokeStyle='rgba(34,211,238,0.9)';
            ctx.fillRect(pl+5,pt+5,208,34);ctx.strokeRect(pl+5,pt+5,208,34);
            ctx.fillStyle='#67e8f9';
            ctx.fillText('X1 '+fmtMs(t1),pl+10,pt+18);
            ctx.fillText('X2 '+fmtMs(t2),pl+88,pt+18);
            ctx.fillText('Δt '+fmtMs(dt),pl+166,pt+18);
            ctx.fillStyle='#bae6fd';ctx.fillText('拖动青色竖线调整时间游标',pl+10,pt+32);

            const ybw=206,ybx=pr-ybw-5;
            ctx.fillStyle='rgba(34,25,15,0.94)';
            ctx.strokeStyle='rgba(245,158,11,0.9)';
            ctx.fillRect(ybx,pt+5,ybw,34);ctx.strokeRect(ybx,pt+5,ybw,34);
            ctx.fillStyle='#fbbf24';
            ctx.fillText('Y1 '+v1.toFixed(3),ybx+5,pt+18);
            ctx.fillText('Y2 '+v2.toFixed(3),ybx+88,pt+18);
            ctx.fillText('ΔY '+dv.toFixed(3),ybx+170,pt+18);
            ctx.fillStyle='#fde68a';ctx.fillText('拖动黄色横线调整幅值游标',ybx+5,pt+32);

            ctx.fillStyle='#22d3ee';ctx.fillText('X1',cx1+4,pt+52);
            ctx.fillText('X2',cx2+4,pt+52);
            ctx.fillStyle='#f59e0b';ctx.fillText('Y1',pr-20,cy1-4);
            ctx.fillText('Y2',pr-20,cy2-4);
            ctx.restore();
        }

        // 双击标记（SerialWork 风格：红点 + 说明框）
        for(let mi=0;mi<markers.length;mi++){
            const mk=markers[mi],x=X(mk.x),y=Y(mk.y);
            ctx.fillStyle='#ff5050';ctx.beginPath();ctx.arc(x,y,4,0,Math.PI*2);ctx.fill();
            ctx.fillStyle='rgba(45,45,50,0.92)';ctx.strokeStyle='rgba(100,150,255,0.7)';
            const mw=140,mh=34;
            ctx.fillRect(x+6,y-mh-4,mw,mh);ctx.strokeRect(x+6,y-mh-4,mw,mh);
            ctx.fillStyle='#f0f0f0';ctx.font='10px Consolas,monospace';
            ctx.fillText('X: '+fmtMs(mk.x),x+12,y-mh+5);
            ctx.fillText('Y: '+mk.y.toFixed(2),x+12,y-mh+18);
        }

        // 十字光标 tracer（SerialWork 红色虚线 + X/Y 读数）
        if(cursorX>=pl&&cursorX<=pr&&cursorY>=pt&&cursorY<=pb){
            ctx.strokeStyle='rgba(255,60,60,0.85)';ctx.lineWidth=1;ctx.setLineDash([4,4]);
            ctx.beginPath();ctx.moveTo(cursorX,pt);ctx.lineTo(cursorX,pb);ctx.stroke();
            ctx.beginPath();ctx.moveTo(pl,cursorY);ctx.lineTo(pr,cursorY);ctx.stroke();
            ctx.setLineDash([]);
            const ct=tLeft+(cursorX-pl)/pw*(tRight-tLeft);
            const cv=vmax-(cursorY-pt)/ph*(vmax-vmin);
            ctx.fillStyle='rgba(45,45,45,0.92)';ctx.strokeStyle='rgba(100,100,100,0.8)';
            const tw=160,th=36;
            ctx.fillRect(cursorX+6,cursorY-24,tw,th);ctx.strokeRect(cursorX+6,cursorY-24,tw,th);
            ctx.fillStyle='#fff';ctx.font='11px Consolas,monospace';
            ctx.fillText('X: '+fmtMs(ct),cursorX+12,cursorY-8);
            ctx.fillText('Y: '+cv.toFixed(3),cursorX+12,cursorY+8);
        }
        // 坐标轴独立缩放时显示穿过鼠标位置的基准线，缩放过程中该线保持不动。
        if(axisHover==='x'&&cursorX>=pl&&cursorX<=pr){
            ctx.save();ctx.strokeStyle='rgba(34,211,238,0.72)';ctx.lineWidth=1;ctx.setLineDash([5,4]);
            ctx.beginPath();ctx.moveTo(cursorX,pt);ctx.lineTo(cursorX,pb);ctx.stroke();ctx.restore();
        }else if(axisHover==='y'&&cursorY>=pt&&cursorY<=pb){
            ctx.save();ctx.strokeStyle='rgba(245,158,11,0.72)';ctx.lineWidth=1;ctx.setLineDash([5,4]);
            ctx.beginPath();ctx.moveTo(pl,cursorY);ctx.lineTo(pr,cursorY);ctx.stroke();ctx.restore();
        }

        // 帧率来自 RTT 帧序号，与启用通道数无关；放在 X 轴刻度上方避免遮挡。
        const fmtLost=function(n){
            if(n>=1e9)return (n/1e9).toFixed(1)+'G';
            if(n>=1e6)return (n/1e6).toFixed(1)+'M';
            if(n>=1e4)return (n/1e3).toFixed(1)+'k';
            return String(n);
        };
        const rateText=Math.round(pps)+' pps'+(rttLost?' · L'+fmtLost(rttLost):'');
        const badgeY=Math.max(pt+4,h-49);
        ctx.fillStyle='rgba(50,50,50,0.85)';ctx.fillRect(w-128,badgeY,120,19);
        ctx.fillStyle=rttLost?'#ff8080':'#fff';ctx.font='10px Consolas,monospace';
        ctx.fillText(rateText,w-124,badgeY+13);

        if(lastDataTime){document.getElementById('info').textContent='最新: '+lastDataTime;}
    }

    // —— 交互：滚轮缩放 / 拖拽平移（自动跟随关闭时）/ 双击标记 ——
    const canvas=document.getElementById('c');
    canvas.onwheel=function(e){
        e.preventDefault();
        const b=plotBounds(),p=canvasPoint(e);
        // 按滚轮增量换算缩放系数：传统滚轮一格≈1.16x；触控板平滑滚动是小增量高频事件，
        // 若每帧固定 1.2x 会瞬间放大几十倍，观感就是画面在乱跳
        const dy=e.deltaY;
        let zf;
        if(dy===0)return;
        if(e.deltaMode===1)zf=dy>0?1.2:1/1.2;
        else zf=Math.pow(1.0015,dy);
        zf=Math.max(0.5,Math.min(2,zf));
        const mx=Math.max(0,Math.min(1,(p.x-b.pl)/b.pw));
        const my=Math.max(0,Math.min(1,(p.y-b.pt)/b.ph));
        const zone=axisZone(p,b);

        // X 轴区域：只缩放 X，Y 范围完全不变，鼠标下的时间点固定不动。
        if(zone==='x'){ zoomXAt(zf,mx,true); requestDraw(); return; }
        // Y 轴区域：只缩放 Y，X 范围完全不变，鼠标下的幅值点固定不动。
        if(zone==='y'){ zoomYAt(zf,my,true); requestDraw(); return; }

        // Ctrl/Cmd+滚轮：仅缩放 Y（可选，用于单独调幅值）
        if(e.ctrlKey||e.metaKey){ zoomYAt(zf,my,true); requestDraw(); return; }
        // Shift+滚轮：仅缩放 X（可选，用于单独调时间窗）
        if(e.shiftKey){ zoomXAt(zf,mx,true); requestDraw(); return; }

        // 图内滚轮：X、Y 都以光标为锚点同时缩放，鼠标下的采样点保持不动。
        zoomXAt(zf,mx,true);
        zoomYAt(zf,my,true);
        requestDraw();
    };
    // 当前视窗左右边界（唯一来源：draw / 缩放 / 拖拽 / 双击标记 全部用它）
    // 跟随模式：最新数据固定在视窗 baselineRatio 处，左边界按 SerialWork 规则不小于 0（宽度不变）
    // 非跟随模式：使用固定左边界 viewLeft；未设定时保持「最新数据贴右边界」
    function winRange(){
        if(!isFinite(latestT))return {tLeft:0,tRight:viewW};
        let left;
        if(autoScroll)left=latestT-viewW*baselineRatio;
        else left=(viewLeft<0)?Math.max(0,latestT-viewW):viewLeft;
        if(left<0)left=0;
        return {tLeft:left,tRight:left+viewW};
    }
    function curTLeft(){ return winRange().tLeft; }
    function curTRight(){ return winRange().tRight; }
    // X 轴缩放。anchorAtCursor=true 时严格保持鼠标下的时间位置不变；
    // 若与跟随锚点兼容则继续跟随，否则切换为手动窗口，避免锚点被 clamp 拉走。
    function zoomXAt(zf,mx,anchorAtCursor){
        const win=winRange();
        const newW=Math.min(600000,Math.max(20,viewW*zf));
        if(anchorAtCursor){
            const anchorT=win.tLeft+mx*(win.tRight-win.tLeft);
            const nextLeft=anchorT-mx*newW;
            viewW=newW;
            if(autoScroll){
                const nextRatio=(latestT-nextLeft)/newW;
                if(nextRatio>=0&&nextRatio<=1){
                    baselineRatio=nextRatio;
                }else{
                    autoScroll=false;
                    viewLeft=Math.max(0,nextLeft);
                    updateScrollBtn();
                }
            }else{
                viewLeft=Math.max(0,nextLeft);
            }
        }else if(autoScroll){
            viewW=newW;
        }else{
            const cT=win.tLeft+mx*(win.tRight-win.tLeft);
            viewW=newW;
            viewLeft=Math.max(0,cT-mx*newW);
        }
        updateWinBox();
    }
    // Y 轴缩放。anchorAtCursor=true 时以鼠标下的幅值点为锚点，并自动退出 Y 自动范围。
    function zoomYAt(zf,my,anchorAtCursor){
        const win=winRange();
        const vr=viewRange(win.tLeft,win.tRight);
        if(!vr)return;
        if(autoScale){
            if(!anchorAtCursor)return;
            viewVMin=vr.min;viewVMax=vr.max;
            autoScale=false;updateScaleBtn();
        }
        const curMin=viewVMin===null?vr.min:viewVMin;
        const curMax=viewVMax===null?vr.max:viewVMax;
        const nr=Math.max(1e-12,(curMax-curMin)*zf);
        if(anchorAtCursor){
            const cV=curMax-my*(curMax-curMin);
            viewVMax=cV+my*nr;
            viewVMin=viewVMax-nr;
        }else{
            const cV=(curMin+curMax)/2;
            viewVMin=cV-nr/2;viewVMax=cV+nr/2;
        }
    }
    canvas.onmousedown=function(e){
        const p=canvasPoint(e),b=plotBounds();
        if(measureCursorsVisible&&p.x>=b.pl&&p.x<=b.pr&&p.y>=b.pt&&p.y<=b.pb){
            const px1=b.pl+b.pw*measure.x1,px2=b.pl+b.pw*measure.x2;
            const py1=b.pt+b.ph*measure.y1,py2=b.pt+b.ph*measure.y2;
            const hits=[
                {kind:'x1',d:Math.abs(p.x-px1)},
                {kind:'x2',d:Math.abs(p.x-px2)},
                {kind:'y1',d:Math.abs(p.y-py1)},
                {kind:'y2',d:Math.abs(p.y-py2)}
            ].sort(function(a,c){return a.d-c.d;});
            if(hits[0].d<=8){cursorDrag=hits[0].kind;dragging=false;return;}
        }
        dragging=true;dragStartX=p.x;dragStartY=p.y;
        dragStartLeft=curTLeft();
        const vr=viewRange(dragStartLeft,curTRight());
        dragStartVMin=vr?vr.min:null;dragStartVMax=vr?vr.max:null;
    };
    canvas.onmouseup=function(){dragging=false;cursorDrag=null;};
    window.addEventListener('mouseup',function(){dragging=false;cursorDrag=null;});
    canvas.onmouseleave=function(){dragging=false;cursorDrag=null;cursorX=-1;cursorY=-1;axisHover='';canvas.style.cursor='crosshair';requestDraw();};
    canvas.onmousemove=function(e){
        const p=canvasPoint(e),b=plotBounds();
        cursorX=p.x;cursorY=p.y;
        axisHover=axisZone(p,b);
        if(cursorDrag){
            if(cursorDrag==='x1')measure.x1=Math.max(0,Math.min(1,(p.x-b.pl)/b.pw));
            if(cursorDrag==='x2')measure.x2=Math.max(0,Math.min(1,(p.x-b.pl)/b.pw));
            if(cursorDrag==='y1')measure.y1=Math.max(0,Math.min(1,(p.y-b.pt)/b.ph));
            if(cursorDrag==='y2')measure.y2=Math.max(0,Math.min(1,(p.y-b.pt)/b.ph));
            requestDraw();return;
        }
        if(dragging){
            const newLeft=dragStartLeft-(p.x-dragStartX)/b.pw*viewW;
            if(autoScroll){
                // 跟随模式：拖拽 = 调整锚点比例（最新数据始终留在视野内，clamp 0~1）
                baselineRatio=Math.max(0,Math.min(1,(latestT-newLeft)/viewW));
            }else{
                viewLeft=Math.max(0,newLeft);
            }
            // 仅「Y自动」关闭时允许拖拽平移 Y
            if(!autoScale&&dragStartVMin!==null){
                const dy=(p.y-dragStartY)/b.ph*(dragStartVMax-dragStartVMin);
                viewVMin=dragStartVMin+dy;viewVMax=dragStartVMax+dy;
            }
        }
        let cv=axisHover==='x'?'ew-resize':axisHover==='y'?'ns-resize':'crosshair';
        if(measureCursorsVisible&&p.x>=b.pl&&p.x<=b.pr&&p.y>=b.pt&&p.y<=b.pb){
            const px1=b.pl+b.pw*measure.x1,px2=b.pl+b.pw*measure.x2;
            const py1=b.pt+b.ph*measure.y1,py2=b.pt+b.ph*measure.y2;
            if(Math.min(Math.abs(p.x-px1),Math.abs(p.x-px2))<=8)cv='col-resize';
            else if(Math.min(Math.abs(p.y-py1),Math.abs(p.y-py2))<=8)cv='row-resize';
        }
        if(canvas.style.cursor!==cv)canvas.style.cursor=cv;
        requestDraw();
    };
    canvas.ondblclick=function(e){
        const p=canvasPoint(e),b=plotBounds();
        if(p.x<b.pl||p.x>b.pr||p.y<b.pt||p.y>b.pb)return;
        const tl=curTLeft(), tRange=viewW;
        const vr=calcVMinMax();
        if(!vr)return;
        const ct=tl+(p.x-b.pl)/b.pw*tRange;
        const cv=vr.max-(p.y-b.pt)/b.ph*(vr.max-vr.min);
        markers.push({x:ct,y:cv});
        requestDraw();
    };

    function calcVMinMax(){
        return viewRange(curTLeft(),curTRight());
    }

    // Y 自动取样范围 = 整个缓冲区（SerialWork 的做法）。按 dataVersion 缓存，避免每帧全量遍历。
    function allDataRange(){
        if(allRangeVersion!==dataVersion){
            allRangeVersion=dataVersion;
            let mn=Infinity,mx=-Infinity;
            for(let i=0;i<varNames.length;i++){
                const n=varNames[i];
                if(visFlags[n]===false)continue;
                const d=values[n];
                if(!d)continue;
                for(let k=0;k<d.length;k++){const v=d[k];if(v<mn)mn=v;if(v>mx)mx=v;}
            }
            allVMin=isFinite(mn)?mn:null;allVMax=isFinite(mx)?mx:null;
        }
        return allVMin===null?null:{min:allVMin,max:allVMax};
    }
    // 可见通道的 Y 范围：yRangeSource='all' 时取整个缓冲，否则取 [tl,tr] 可见窗口
    function dataVMinMax(tl,tr){
        if(yRangeSource==='all')return allDataRange();
        const vis=varNames.filter(function(n){return visFlags[n]!==false;});
        let vmin=Infinity,vmax=-Infinity;
        for(let vi=0;vi<vis.length;vi++){
            const d=values[vis[vi]],ts=timeSeries[vis[vi]];
            if(!d||!ts)continue;
            const s=lowerBound(ts,tl),e=upperBound(ts,tr);
            for(let i=s;i<e;i++){if(d[i]<vmin)vmin=d[i];if(d[i]>vmax)vmax=d[i];}
        }
        if(!isFinite(vmin))return null;
        return {min:vmin,max:vmax};
    }
    // 实际绘制用范围：手动（autoScale 关闭且已设定）优先，否则自动（5% 边距）
    function effectiveVMinMax(tl,tr){
        if(!autoScale&&viewVMin!==null&&viewVMax!==null)return {min:viewVMin,max:viewVMax};
        const r=dataVMinMax(tl,tr);
        if(!r)return null;
        if(autoScale){const m=((r.max-r.min)||1)*0.05;return {min:r.min-m,max:r.max+m};}
        return r;
    }
    function viewRange(tl,tr){
        const r=effectiveVMinMax(tl,tr);
        if(!r)return null;
        if(r.max<=r.min)return {min:r.min-1,max:r.max+1};
        return r;
    }
    function updateYInfo(vmin,vmax){
        const el=document.getElementById('yinfo');
        if(!el)return;
        const t=(autoScale?('Y自动'+(yRangeSource==='all'?'/全量 ':'/可见 ')):'Y手动 ')+vmin.toFixed(2)+' ~ '+vmax.toFixed(2);
        if(el.textContent!==t)el.textContent=t;
    }
    function updateXInfo(span){
        const el=document.getElementById('xinfo');
        if(!el)return;
        const t='X '+Math.round(span)+'ms';
        if(el.textContent!==t)el.textContent=t;
    }

    // 暂停按钮：状态变化时同步切换图标（⏸/▶）、标题与高亮
    function updatePauseBtn(){
        const b=document.getElementById('pauseBtn');
        if(!b)return;
        b.textContent=paused?'▶':'⏸';
        b.className=paused?'ac':'';
        b.title=paused?'继续':'暂停';
    }
    function togglePause(){paused=!paused;vscode.postMessage({type:'togglePause'});updatePauseBtn();}
    function zoomReset(){autoScroll=true;baselineRatio=1.0;viewLeft=-1;autoScale=true;viewVMin=null;viewVMax=null;updateScrollBtn();updateScaleBtn();requestDraw();}
    function updateScaleBtn(){document.getElementById('scaleBtn').className=autoScale?'ac':'';}
    function toggleAutoScale(){
        autoScale=!autoScale;
        if(!autoScale){
            // 关闭自动缩放：以当前显示的 Y 范围作为手动初始范围，避免画面跳变
            const r=dataVMinMax(curTLeft(),curTRight());
            if(r){const m=((r.max-r.min)||1)*0.05;viewVMin=r.min-m;viewVMax=r.max+m;}
        }
        updateScaleBtn();requestDraw();
    }
    // 跟随开关：开启时按当前画面反推锚点比例（不跳变），关闭时把当前窗口固化成 viewLeft/viewW
    function toggleAutoScroll(){
        if(autoScroll){
            viewLeft=curTLeft();
            autoScroll=false;
        }else{
            baselineRatio=Math.max(0,Math.min(1,(latestT-curTLeft())/viewW));
            autoScroll=true;
        }
        updateScrollBtn();requestDraw();
    }
    function updateScrollBtn(){document.getElementById('scrollBtn').className=autoScroll?'ac':'';}
    function updateWinBox(){const wi=document.getElementById('win');if(wi)wi.value=Math.round(viewW);}
    function toggleVis(name){
        visFlags[name]=visFlags[name]===false?true:false;
        vscode.postMessage({type:'visibility',name:name,visible:visFlags[name]!==false});
        dataVersion++;updateChips();requestDraw();
    }
    function clearMarkers(){markers=[];requestDraw();}
    function resetLocalTimeline(){
        values={};timeSeries={};lastVals={};latestT=-Infinity;viewLeft=-1;
        allRangeVersion=-1;allVMin=null;allVMax=null;pps=0;rttLost=0;statsSeenAt=0;lastDataTime='';
        dataVersion++;
    }
    function clearTimeline(){
        resetLocalTimeline();vscode.postMessage({type:'clear'});
        requestDraw();updateChips();
    }
    function clearAllWaveforms(){
        if(!confirm('清除所有波形通道和采样数据？'))return;
        resetLocalTimeline();markers=[];varNames=[];visFlags={};channelColors={};chipsKey='';chipRefs.clear();
        vscode.postMessage({type:'clearAll'});
        requestDraw();updateChips();
    }
    function updateCursorBtn(){const b=document.getElementById('cursorBtn');if(b)b.className=measureCursorsVisible?'ac':'';}
    function toggleMeasureCursors(){
        measureCursorsVisible=!measureCursorsVisible;
        if(!measureCursorsVisible)cursorDrag=null;
        updateCursorBtn();requestDraw();
    }
    function closeMoreMenu(){
        const menu=document.getElementById('moreMenu');
        if(menu)menu.classList.remove('open');
    }
    function toggleMoreMenu(ev){
        if(ev)ev.stopPropagation();
        const menu=document.getElementById('moreMenu');
        if(menu)menu.classList.toggle('open');
    }

    function exportCSV(){
        if(!varNames.length)return;
        let allTimes=new Set();
        for(const name of varNames){const ts=timeSeries[name];if(ts)for(let i=0;i<ts.length;i++)allTimes.add(ts[i]);}
        const sorted=Array.from(allTimes).sort(function(a,b){return a-b;});
        const idxMaps={};
        for(const name of varNames){
            const ts=timeSeries[name],m=new Map();
            if(ts)for(let i=0;i<ts.length;i++){if(!m.has(ts[i]))m.set(ts[i],i);}
            idxMaps[name]=m;
        }
        // SerialWork 风格：第一列 Time(ms)
        const header='Time(ms),'+varNames.join(',');
        const rows=[header];
        const t0=sorted.length?sorted[0]:0;
        for(let r=0;r<sorted.length;r++){
            const t=sorted[r];
            const parts=[(t-t0).toFixed(2)];
            for(const name of varNames){
                const d=values[name],m=idxMaps[name];
                const i=m?m.get(t):-1;
                parts.push(d&&i>=0&&i<d.length?String(d[i]):'');
            }
            rows.push(parts.join(','));
        }
        const csv=rows.join(String.fromCharCode(10));
        const blob=new Blob([csv],{type:'text/csv'}),url=URL.createObjectURL(blob);
        const a=document.createElement('a');a.href=url;a.download='waveform.csv';a.click();URL.revokeObjectURL(url);
    }

    function escapeHtml(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');}
    function updateChips(){
        const d=document.getElementById('varlist'),h=document.getElementById('hint');
        h.style.display=varNames.length===0?'inline':'none';
        // 仅在变量集合变化时重建 DOM。此前每帧 data 更新都重建 innerHTML，
        // 元素在 mousedown/mouseup 之间被替换导致 click 丢失，表现为"更新时点不动/隐藏不了"。
        const key=varNames.join('\u0001');
        if(key!==chipsKey){
            chipsKey=key;chipRefs=new Map();
            d.innerHTML='';
            for(let i=0;i<varNames.length;i++){
                const n=varNames[i];
                const div=document.createElement('div');
                div.className='chip';
                div.title='点击暂停/启用该变量（同时停发对应 RTT 数据）；点击左侧色点修改通道颜色';
                const initialColor=channelColor(n);
                div.style.setProperty('--chip-color',initialColor);
                const colorInput=document.createElement('input');
                colorInput.type='color';colorInput.className='color';colorInput.value=initialColor;
                colorInput.title='修改通道颜色';colorInput.setAttribute('aria-label','修改 '+n+' 的颜色');
                colorInput.addEventListener('click',function(ev){ev.stopPropagation();});
                colorInput.addEventListener('mousedown',function(ev){ev.stopPropagation();});
                colorInput.addEventListener('input',function(){applyChannelColor(n,colorInput.value,false);});
                colorInput.addEventListener('change',function(){applyChannelColor(n,colorInput.value,true);});
                div.appendChild(colorInput);
                const label=document.createElement('span');
                label.className='name';label.textContent=n;
                div.appendChild(label);
                const val=document.createElement('span');val.className='val';div.appendChild(val);
                const rm=document.createElement('span');rm.className='rm';rm.textContent='x';div.appendChild(rm);
                div.addEventListener('click',function(){toggleVis(n);});
                rm.addEventListener('click',function(ev){ev.stopPropagation();rmv(n);});
                d.appendChild(div);
                chipRefs.set(n,{el:div,val:val,color:colorInput});
            }
        }
        // 只更新数值文本与隐藏状态，不触碰 DOM 结构
        for(let i=0;i<varNames.length;i++){
            const n=varNames[i],ref=chipRefs.get(n);
            if(!ref)continue;
            const cls=visFlags[n]===false?'chip off':'chip';
            if(ref.el.className!==cls)ref.el.className=cls;
            const v=(lastVals[n]!==undefined)?lastVals[n].toFixed(3):'--';
            if(ref.val.textContent!==v)ref.val.textContent=v;
            const color=channelColor(n);
            if(ref.el.style.getPropertyValue('--chip-color')!==color)ref.el.style.setProperty('--chip-color',color);
            if(ref.color&&ref.color.value!==color)ref.color.value=color;
        }
    }
    function rmv(name){vscode.postMessage({type:'remove',name:name});}

    const vscode=acquireVsCodeApi();
    window.addEventListener('message',function(e){
        const msg=e.data;
        if(msg.type==='init'){
            varNames=msg.names;
            channelColors={};
            if(msg.colors&&typeof msg.colors==='object'&&!Array.isArray(msg.colors)){
                for(const [name,color] of Object.entries(msg.colors)){
                    if(/^#[0-9a-fA-F]{6}$/.test(String(color)))channelColors[name]=String(color).toLowerCase();
                }
            }
            if(msg.clear){values={};timeSeries={};lastVals={};latestT=-Infinity;dataVersion++;}
            if(Array.isArray(msg.disabledNames)){
                const disabled=new Set(msg.disabledNames);
                for(const name of varNames){visFlags[name]=!disabled.has(name);}
            }
            for(const key of Object.keys(values)){if(!varNames.includes(key)){delete values[key];}}
            for(const key of Object.keys(timeSeries)){if(!varNames.includes(key)){delete timeSeries[key];}}
            if(typeof msg.paused==='boolean'){paused=msg.paused;updatePauseBtn();}
            dataVersion++;
            if(typeof msg.refreshMs==='number'){
                const sel=document.getElementById('ref');
                const sv=String(msg.refreshMs);
                if(![...sel.options].some(function(o){return o.value===sv;})){
                    const o=document.createElement('option');o.value=sv;o.text=msg.refreshMs+'ms';sel.appendChild(o);
                }
                sel.value=sv;
            }
            updateChips();requestDraw();
        }
        if(msg.type==='data'){
            if(!paused){
                const d=msg.data||{};
                for(const name in d){
                    const e=d[name];
                    let v=values[name]||[],ts=timeSeries[name]||[];
                    if(e.start===0){
                        v=e.values;ts=e.times;
                    }else if(e.start>v.length){
                        v=e.values;ts=e.times;
                    }else{
                        const drop=v.length-e.start;
                        if(drop>0){v=v.slice(drop);ts=ts.slice(drop);}
                        for(let i=0;i<e.values.length;i++){
                            v.push(e.values[i]);
                            ts.push(e.times[i]);
                        }
                    }
                    values[name]=v;timeSeries[name]=ts;
                    if(e.values.length){lastVals[name]=e.values[e.values.length-1];}
                }
                lastDataTime=new Date().toLocaleTimeString();
                dataVersion++;
                updateChips();
                requestDraw();
            }
        }
        if(msg.type==='stats'){
            pps=Number.isFinite(msg.fps)?msg.fps:0;
            rttLost=Number.isFinite(msg.lost)?msg.lost:0;
            statsSeenAt=Date.now();
            requestDraw();
        }
        if(msg.type==='paused'){paused=msg.paused;updatePauseBtn();if(!paused)requestDraw();}
    });

    // 后端每 500 ms 用固件序号统计一次；超过 1.5 s 没有统计则显示 0。
    setInterval(function(){
        if(statsSeenAt&&Date.now()-statsSeenAt>1500)pps=0;
        if(!paused)requestDraw();
    },1000);

    document.getElementById('win').addEventListener('change',function(){
        const v=parseInt(this.value);
        if(v&&v>=20){viewW=Math.min(600000,v);requestDraw();}
    });

    document.getElementById('ysrc').addEventListener('change',function(){
        yRangeSource=this.value==='all'?'all':'visible';
        requestDraw();
    });

    document.getElementById('ref').addEventListener('change',function(){
        const v=parseInt(this.value);
        if(v&&v>=16){vscode.postMessage({type:'setRefresh',ms:v});}
    });

    document.addEventListener('click',function(e){
        const wrap=document.getElementById('moreWrap');
        if(wrap&&!wrap.contains(e.target))closeMoreMenu();
    });
    document.addEventListener('keydown',function(e){
        if(e.key==='Escape')closeMoreMenu();
    });

    // 工具栏上的下拉框/输入框不允许被滚轮改值：避免光标停在工具栏时"滚轮居然在改配置"
    document.addEventListener('wheel',function(e){
        const t=e.target;
        if(t&&(t.tagName==='SELECT'||t.tagName==='INPUT'))e.preventDefault();
    },{passive:false});

    requestDraw();
    updateChips();
    updatePauseBtn();
    updateCursorBtn();
    updateWinBox();
    vscode.postMessage({type:'ready'});
    </script></body></html>`;
}
