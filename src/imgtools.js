/* FREE.A: công cụ xử lý ảnh nâng cao, chỉ tải trong trang quản trị.
   1. Tự tìm và xóa watermark trên từng ảnh: dò vùng chữ bằng AI (PP-OCRv5), tách đúng từng nét chữ, ký hiệu, nhãn mã hàng
      chèn lên ảnh (không xóa cả vùng), giữ nguyên chữ in trên sản phẩm và mọi thứ trên người mẫu. Nhiều ảnh cùng nhà sỉ
      thì so các ảnh với nhau để lấy hình nét chung, chính xác hơn. Phần nền dưới nét chữ do AI (LaMa) vẽ lại.
   2. Xóa vùng tô tay: tự dò đúng nét chữ trong vùng tô rồi chỉ xóa các nét đó.
   3. Cắt khung 4:5 giữ trọn người mẫu: nhận diện người (MediaPipe), luôn giữ đầu, thiếu chỗ thì nới nền hai bên.
   Mọi xử lý chạy trên máy người dùng, ảnh không gửi đi đâu. */
(()=>{
"use strict";
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
const tick=()=>new Promise(r=>setTimeout(r,0));
const cnv=(w,h)=>{const c=document.createElement("canvas");c.width=Math.max(1,w|0);c.height=Math.max(1,h|0);return c};
const g2d=c=>c.getContext("2d",{willReadFrequently:true});
let SEED=12345;const rnd=()=>(SEED=(SEED*1103515245+12345)>>>0)/4294967296;

/* ---------- đọc, ghi điểm ảnh ---------- */
function readRGB(c,x,y,w,h){
  const d=g2d(c).getImageData(x,y,w,h).data,n=w*h,o=new Float32Array(n*3);
  for(let i=0,j=0;i<n;i++,j+=4){o[i*3]=d[j];o[i*3+1]=d[j+1];o[i*3+2]=d[j+2]}
  return o;
}
function readRGB8(c,x,y,w,h){
  const d=g2d(c).getImageData(x,y,w,h).data,n=w*h,o=new Uint8Array(n*3);
  for(let i=0,j=0;i<n;i++,j+=4){o[i*3]=d[j];o[i*3+1]=d[j+1];o[i*3+2]=d[j+2]}
  return o;
}
function writeRGB(c,F,x,y,w,h,M){
  const g=g2d(c),im=g.getImageData(x,y,w,h),d=im.data,n=w*h;
  for(let i=0,j=0;i<n;i++,j+=4){if(M&&!M[i])continue;d[j]=F[i*3];d[j+1]=F[i*3+1];d[j+2]=F[i*3+2];d[j+3]=255}
  g.putImageData(im,x,y);
}
async function decode(file){
  try{return await createImageBitmap(file)}catch(e){}
  const u=URL.createObjectURL(file);
  try{const i=new Image();i.decoding="async";await new Promise((ok,no)=>{i.onload=ok;i.onerror=()=>no({code:"load"});i.src=u});return i}
  finally{setTimeout(()=>URL.revokeObjectURL(u),3000)}
}
const dims=b=>[b.naturalWidth||b.width,b.naturalHeight||b.height];
const shut=b=>{if(b&&b.close)b.close()};
/* vẽ ảnh vào khung w×h (kéo giãn đúng tỉ lệ khi cùng khổ) */
function drawTo(b,w,h){const c=cnv(w,h),x=g2d(c);x.imageSmoothingEnabled=true;x.imageSmoothingQuality="high";x.drawImage(b,0,0,w,h);return c}

/* ---------- lọc mờ Gauss (3 lượt lọc hộp) ---------- */
function boxSizes(s){const n=3,wi=Math.sqrt(12*s*s/n+1);let wl=Math.floor(wi);if(wl%2===0)wl--;const wu=wl+2,m=Math.round((12*s*s-n*wl*wl-4*n*wl-3*n)/(-4*wl-4));const o=[];for(let i=0;i<n;i++)o.push(i<m?wl:wu);return o}
function boxH(a,b,w,h,C,r){const n=2*r+1;
  for(let y=0;y<h;y++){const row=y*w;for(let c=0;c<C;c++){let s=0;
    for(let k=-r;k<=r;k++)s+=a[(row+clamp(k,0,w-1))*C+c];
    for(let x=0;x<w;x++){b[(row+x)*C+c]=s/n;s+=a[(row+(x+r+1<w?x+r+1:w-1))*C+c]-a[(row+(x-r>0?x-r:0))*C+c]}}}}
function boxV(a,b,w,h,C,r){const n=2*r+1;
  for(let x=0;x<w;x++)for(let c=0;c<C;c++){let s=0;
    for(let k=-r;k<=r;k++)s+=a[(clamp(k,0,h-1)*w+x)*C+c];
    for(let y=0;y<h;y++){b[(y*w+x)*C+c]=s/n;s+=a[((y+r+1<h?y+r+1:h-1)*w+x)*C+c]-a[((y-r>0?y-r:0)*w+x)*C+c]}}}
function blur(src,w,h,C,s){
  const a=Float32Array.from(src);if(s<.35)return a;const b=new Float32Array(a.length);
  for(const bs of boxSizes(s)){const r=(bs-1)>>1;if(r<1)continue;boxH(a,b,w,h,C,r);boxV(b,a,w,h,C,r)}
  return a;
}

/* ---------- khoảng cách Euclid tới điểm gần nhất (Felzenszwalb), giãn, co ---------- */
function edt1(f,n,d,v,z){
  let k=0;v[0]=0;z[0]=-1e30;z[1]=1e30;
  for(let q=1;q<n;q++){let s=((f[q]+q*q)-(f[v[k]]+v[k]*v[k]))/(2*q-2*v[k]);
    while(s<=z[k]){k--;s=((f[q]+q*q)-(f[v[k]]+v[k]*v[k]))/(2*q-2*v[k])}
    k++;v[k]=q;z[k]=s;z[k+1]=1e30}
  k=0;for(let q=0;q<n;q++){while(z[k+1]<q)k++;d[q]=(q-v[k])*(q-v[k])+f[v[k]]}
}
function edt(M,w,h){
  const N=w*h,D=new Float32Array(N),L=Math.max(w,h),f=new Float64Array(L),d=new Float64Array(L),v=new Int32Array(L),z=new Float64Array(L+1);
  for(let i=0;i<N;i++)D[i]=M[i]?0:1e20;
  for(let x=0;x<w;x++){for(let y=0;y<h;y++)f[y]=D[y*w+x];edt1(f,h,d,v,z);for(let y=0;y<h;y++)D[y*w+x]=d[y]}
  for(let y=0;y<h;y++){const o=y*w;for(let x=0;x<w;x++)f[x]=D[o+x];edt1(f,w,d,v,z);for(let x=0;x<w;x++)D[o+x]=d[x]}
  return D;
}
function dilate(M,w,h,r){if(r<=0)return Uint8Array.from(M);const D=edt(M,w,h),o=new Uint8Array(w*h),r2=r*r+1e-6;for(let i=0;i<o.length;i++)o[i]=D[i]<=r2?1:0;return o}
function erode(M,w,h,r){const inv=new Uint8Array(w*h);for(let i=0;i<inv.length;i++)inv[i]=M[i]?0:1;const d=dilate(inv,w,h,r);for(let i=0;i<d.length;i++)d[i]=d[i]?0:1;return d}

/* ---------- vùng liền (8 hướng), ngưỡng trễ ---------- */
function comps(M,w,h){
  const N=w*h,lab=new Int32Array(N),st=new Int32Array(N),out=[];let n=0;
  for(let i=0;i<N;i++){if(!M[i]||lab[i])continue;n++;let sp=0,cnt=0,x0=w,y0=h,x1=-1,y1=-1;st[sp++]=i;lab[i]=n;
    while(sp){const j=st[--sp],x=j%w,y=(j-x)/w;cnt++;if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;
      for(let dy=-1;dy<=1;dy++){const yy=y+dy;if(yy<0||yy>=h)continue;for(let dx=-1;dx<=1;dx++){const xx=x+dx;if(xx<0||xx>=w)continue;const k=yy*w+xx;if(M[k]&&!lab[k]){lab[k]=n;st[sp++]=k}}}}
    out.push({id:n,n:cnt,x0,y0,x1,y1})}
  return{lab,out};
}
function dropSmall(M,w,h,minN){const{lab,out}=comps(M,w,h),bad=new Uint8Array(out.length+1);let any=false;for(const c of out)if(c.n<minN){bad[c.id]=1;any=true}
  if(any)for(let i=0;i<M.length;i++)if(M[i]&&bad[lab[i]])M[i]=0;return M}
function hysteresis(V,w,h,lo,hi){
  const N=w*h,M=new Uint8Array(N),st=new Int32Array(N);
  for(let i=0;i<N;i++){if(V[i]<hi||M[i])continue;let sp=0;M[i]=1;st[sp++]=i;
    while(sp){const j=st[--sp],x=j%w,y=(j-x)/w;
      for(let dy=-1;dy<=1;dy++){const yy=y+dy;if(yy<0||yy>=h)continue;for(let dx=-1;dx<=1;dx++){const xx=x+dx;if(xx<0||xx>=w)continue;const k=yy*w+xx;if(!M[k]&&V[k]>=lo){M[k]=1;st[sp++]=k}}}}}
  return M;
}

/* ---------- trung vị ---------- */
function qsel(a,n,k){let l=0,r=n-1;
  while(r>l){const p=a[(l+r)>>1];let i=l,j=r;while(i<=j){while(a[i]<p)i++;while(a[j]>p)j--;if(i<=j){const t=a[i];a[i]=a[j];a[j]=t;i++;j--}}if(k<=j)r=j;else if(k>=i)l=i;else break}
  return a[k]}
function sampleMedian(V,q){const n=V.length,st=Math.max(1,Math.floor(n/40000)),t=[];for(let i=0;i<n;i+=st)t.push(V[i]);t.sort((a,b)=>a-b);return t[Math.min(t.length-1,Math.floor(t.length*(q==null?.5:q)))]||0}

/* ---------- điền màng mịn (phương trình Laplace) vào chỗ M=1, đa lưới từ thô đến mịn ---------- */
function sor(V,w,h,C,K,it){
  const U=[[],[]];for(let i=0;i<w*h;i++)if(!K[i]){const x=i%w,y=(i-x)/w;U[(x+y)&1].push(i)}
  const A=[Int32Array.from(U[0]),Int32Array.from(U[1])];if(!A[0].length&&!A[1].length)return;const om=1.82;
  for(let t=0;t<it;t++)for(const L of A)for(let q=0;q<L.length;q++){const i=L[q],x=i%w;
    let n=0,s0=0,s1=0,s2=0;
    if(x>0){const j=(i-1)*C;n++;s0+=V[j];if(C>1){s1+=V[j+1];s2+=V[j+2]}}
    if(x<w-1){const j=(i+1)*C;n++;s0+=V[j];if(C>1){s1+=V[j+1];s2+=V[j+2]}}
    if(i>=w){const j=(i-w)*C;n++;s0+=V[j];if(C>1){s1+=V[j+1];s2+=V[j+2]}}
    if(i<w*(h-1)){const j=(i+w)*C;n++;s0+=V[j];if(C>1){s1+=V[j+1];s2+=V[j+2]}}
    const j=i*C;V[j]+=om*(s0/n-V[j]);if(C>1){V[j+1]+=om*(s1/n-V[j+1]);V[j+2]+=om*(s2/n-V[j+2])}}
}
function harmonicFill(F,w,h,C,M,fine){
  let unk=0;for(let i=0;i<w*h;i++)if(M[i])unk++;if(!unk)return F;
  const K0=new Uint8Array(w*h);for(let i=0;i<K0.length;i++)K0[i]=M[i]?0:1;
  const L=[{w,h,V:F,K:K0}];
  for(;;){const P=L[L.length-1];let miss=false;for(let i=0;i<P.K.length;i++)if(!P.K[i]){miss=true;break}
    if(!miss||(P.w<=2&&P.h<=2))break;
    const w2=(P.w+1)>>1,h2=(P.h+1)>>1,V2=new Float32Array(w2*h2*C),K2=new Uint8Array(w2*h2);
    for(let y=0;y<h2;y++)for(let x=0;x<w2;x++){let n=0;const i2=y*w2+x;
      for(let dy=0;dy<2;dy++){const yy=2*y+dy;if(yy>=P.h)continue;for(let dx=0;dx<2;dx++){const xx=2*x+dx;if(xx>=P.w)continue;const j=yy*P.w+xx;if(!P.K[j])continue;n++;for(let c=0;c<C;c++)V2[i2*C+c]+=P.V[j*C+c]}}
      if(n){K2[i2]=1;for(let c=0;c<C;c++)V2[i2*C+c]/=n}}
    L.push({w:w2,h:h2,V:V2,K:K2})}
  const T=L[L.length-1];{let n=0;const m=new Float64Array(C);for(let i=0;i<T.K.length;i++)if(T.K[i]){n++;for(let c=0;c<C;c++)m[c]+=T.V[i*C+c]}
    for(let i=0;i<T.K.length;i++)if(!T.K[i])for(let c=0;c<C;c++)T.V[i*C+c]=n?m[c]/n:0}
  for(let l=L.length-1;l>=0;l--){const P=L[l];
    if(l<L.length-1){const Q=L[l+1];
      for(let y=0;y<P.h;y++){const fy=clamp((y+.5)/2-.5,0,Q.h-1),y0=Math.floor(fy),y1=Math.min(Q.h-1,y0+1),ty=fy-y0;
        for(let x=0;x<P.w;x++){const i=y*P.w+x;if(P.K[i])continue;const fx=clamp((x+.5)/2-.5,0,Q.w-1),x0=Math.floor(fx),x1=Math.min(Q.w-1,x0+1),tx=fx-x0;
          for(let c=0;c<C;c++){const a=Q.V[(y0*Q.w+x0)*C+c],b=Q.V[(y0*Q.w+x1)*C+c],d=Q.V[(y1*Q.w+x0)*C+c],e=Q.V[(y1*Q.w+x1)*C+c];
            P.V[i*C+c]=(a*(1-tx)+b*tx)*(1-ty)+(d*(1-tx)+e*tx)*ty}}}}
    sor(P.V,P.w,P.h,C,P.K,l?10:(fine||30))}
  return F;
}

/* ---------- vá mảng (PatchMatch nhiều tầng, kiểu Content-Aware Fill) ----------
   Điền chỗ M=1 bằng các mảng 7×7 lấy từ phần ảnh còn lại gần đó, bỏ phiếu có trọng số. */
const PR=3;
function complete(D,w,h,M,o){
  o=o||{};let x0=w,y0=h,x1=-1,y1=-1,nh=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(M[y*w+x]){nh++;if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}
  if(!nh)return D;
  /* độ dày lớn nhất của chỗ trống quyết định lấy mảng nguồn xa đến đâu */
  const inv=new Uint8Array(w*h);for(let i=0;i<inv.length;i++)inv[i]=M[i]?0:1;
  const Dh=edt(inv,w,h);let th=0;for(let i=0;i<Dh.length;i++)if(M[i]&&Dh[i]>th)th=Dh[i];th=Math.sqrt(th);
  const mg=Math.round(clamp(8*th+14,18,o.maxMargin||200));
  const rx0=Math.max(0,x0-mg),ry0=Math.max(0,y0-mg),rx1=Math.min(w-1,x1+mg),ry1=Math.min(h-1,y1+mg),rw=rx1-rx0+1,rh=ry1-ry0+1;
  let I=new Float32Array(rw*rh*3),H=new Uint8Array(rw*rh);
  for(let y=0;y<rh;y++)for(let x=0;x<rw;x++){const i=y*rw+x,j=(ry0+y)*w+rx0+x;H[i]=M[j];I[i*3]=D[j*3];I[i*3+1]=D[j*3+1];I[i*3+2]=D[j*3+2]}
  /* o.keep: giữ nội dung đang có trong chỗ trống làm điểm khởi đầu (vd kết quả AI), chỉ tinh lại bằng mảng ảnh thật */
  if(!o.keep)harmonicFill(I,rw,rh,3,H,40);
  /* tháp ảnh */
  const lv=[{w:rw,h:rh,I,H,t:th}];
  while(lv.length<(o.levels||6)){const P=lv[lv.length-1];if(P.t<=2.5||Math.min(P.w,P.h)<6*PR+6)break;
    const w2=(P.w+1)>>1,h2=(P.h+1)>>1,I2=new Float32Array(w2*h2*3),H2=new Uint8Array(w2*h2);
    for(let y=0;y<h2;y++)for(let x=0;x<w2;x++){let n=0;const k=y*w2+x;
      for(let dy=0;dy<2;dy++){const yy=2*y+dy;if(yy>=P.h)continue;for(let dx=0;dx<2;dx++){const xx=2*x+dx;if(xx>=P.w)continue;const j=yy*P.w+xx;n++;if(P.H[j])H2[k]=1;I2[k*3]+=P.I[j*3];I2[k*3+1]+=P.I[j*3+1];I2[k*3+2]+=P.I[j*3+2]}}
      I2[k*3]/=n;I2[k*3+1]/=n;I2[k*3+2]/=n}
    lv.push({w:w2,h:h2,I:I2,H:H2,t:P.t/2})}
  let prev=null;
  for(let l=lv.length-1;l>=0;l--){const P=lv[l];
    if(prev){/* đưa kết quả tầng thô lên tầng mịn */
      const Q=prev;for(let y=0;y<P.h;y++){const fy=clamp((y+.5)/2-.5,0,Q.h-1),ya=Math.floor(fy),yb=Math.min(Q.h-1,ya+1),ty=fy-ya;
        for(let x=0;x<P.w;x++){const i=y*P.w+x;if(!P.H[i])continue;const fx=clamp((x+.5)/2-.5,0,Q.w-1),xa=Math.floor(fx),xb=Math.min(Q.w-1,xa+1),tx=fx-xa;
          for(let c=0;c<3;c++){const a=Q.I[(ya*Q.w+xa)*3+c],b=Q.I[(ya*Q.w+xb)*3+c],d=Q.I[(yb*Q.w+xa)*3+c],e=Q.I[(yb*Q.w+xb)*3+c];P.I[i*3+c]=(a*(1-tx)+b*tx)*(1-ty)+(d*(1-tx)+e*tx)*ty}}}}
    P.nnf=pmLevel(P,prev,l===lv.length-1?7:l?4:3);prev=P}
  for(let y=0;y<rh;y++)for(let x=0;x<rw;x++){const i=y*rw+x;if(!H[i])continue;const j=(ry0+y)*w+rx0+x;D[j*3]=lv[0].I[i*3];D[j*3+1]=lv[0].I[i*3+1];D[j*3+2]=lv[0].I[i*3+2]}
  return D;
}
/* một tầng: lặp tìm mảng giống nhất (PatchMatch) rồi bỏ phiếu */
function pmLevel(P,Q,iters){
  const w=P.w,h=P.h,I=P.I,H=P.H,R=PR,N=w*h;
  const near=dilate(H,w,h,R+.5);  /* tâm mảng chạm chỗ trống */
  const okS=new Uint8Array(N),src=[];
  for(let y=R;y<h-R;y++)for(let x=R;x<w-R;x++){const i=y*w+x;if(!near[i]){okS[i]=1;src.push(i)}}
  if(!src.length){return null}
  const T=[];for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;if(near[i])T.push(i)}
  const nnf=new Int32Array(N).fill(-1),dist=new Float32Array(N).fill(1e30);
  const pick=()=>src[Math.floor(rnd()*src.length)];
  /* khởi tạo: từ tầng thô nếu có, không thì ngẫu nhiên */
  for(const t of T){let s=-1;
    if(Q&&Q.nnf){const x=t%w,y=(t-x)/w,qx=Math.min(Q.w-1,x>>1),qy=Math.min(Q.h-1,y>>1),qs=Q.nnf[qy*Q.w+qx];
      if(qs>=0){const sx=(qs%Q.w)*2+(x&1),sy=((qs/Q.w)|0)*2+(y&1),k=sy*w+sx;if(sx<w&&sy<h&&okS[k])s=k}}
    if(s<0)s=pick();nnf[t]=s}
  const pd=(t,s,cut)=>{const tx=t%w,ty=(t-tx)/w,sx=s%w,sy=(s-sx)/w;let d=0;
    for(let dy=-R;dy<=R;dy++){const yt=clamp(ty+dy,0,h-1),ys=sy+dy,ot=yt*w,os=ys*w;
      for(let dx=-R;dx<=R;dx++){const a=(ot+clamp(tx+dx,0,w-1))*3,b=(os+sx+dx)*3;const e0=I[a]-I[b],e1=I[a+1]-I[b+1],e2=I[a+2]-I[b+2];d+=e0*e0+e1*e1+e2*e2}
      if(d>cut)return d}
    return d};
  for(const t of T)dist[t]=pd(t,nnf[t],1e30);
  const maxR=Math.max(w,h);
  const acc=new Float32Array(N*3),wac=new Float32Array(N),ds=new Float32Array(T.length);
  for(let it=0;it<iters;it++){
    for(let pass=0;pass<2;pass++){const fw=pass===0,st=fw?1:-1;
      for(let q=fw?0:T.length-1;fw?q<T.length:q>=0;q+=st){const t=T[q],x=t%w,y=(t-x)/w;let bs=nnf[t],bd=dist[t];
        /* lan truyền từ hàng xóm */
        const nx=x-st;if(nx>=0&&nx<w){const tn=y*w+nx,sn=nnf[tn];if(sn>=0){const c=sn+st;if(c>=0&&c<N&&okS[c]&&c!==bs){const d=pd(t,c,bd);if(d<bd){bd=d;bs=c}}}}
        const ny=y-st;if(ny>=0&&ny<h){const tn=ny*w+x,sn=nnf[tn];if(sn>=0){const c=sn+st*w;if(c>=0&&c<N&&okS[c]&&c!==bs){const d=pd(t,c,bd);if(d<bd){bd=d;bs=c}}}}
        /* tìm ngẫu nhiên quanh mảng tốt nhất, bán kính giảm dần */
        const bx=bs%w,by=(bs-bx)/w;
        for(let r=maxR;r>=1;r>>=1){const cx=bx+Math.round((rnd()*2-1)*r),cy=by+Math.round((rnd()*2-1)*r);if(cx<R||cy<R||cx>=w-R||cy>=h-R)continue;const c=cy*w+cx;if(!okS[c]||c===bs)continue;const d=pd(t,c,bd);if(d<bd){bd=d;bs=c}}
        nnf[t]=bs;dist[t]=bd}}
    /* bỏ phiếu: mỗi điểm trống = trung bình có trọng số của các mảng phủ lên nó */
    for(let q=0;q<T.length;q++)ds[q]=dist[T[q]];
    const sg=Math.max(1,qsel(Float32Array.from(ds),ds.length,Math.floor(ds.length*.75)))/((2*R+1)*(2*R+1)*3);
    acc.fill(0);wac.fill(0);
    for(const t of T){const s=nnf[t],tx=t%w,ty=(t-tx)/w,sx=s%w,sy=(s-sx)/w,wt=Math.exp(-dist[t]/((2*R+1)*(2*R+1)*3)/(2*sg))+1e-6;
      for(let dy=-R;dy<=R;dy++){const yt=ty+dy;if(yt<0||yt>=h)continue;for(let dx=-R;dx<=R;dx++){const xt=tx+dx;if(xt<0||xt>=w)continue;const k=yt*w+xt;if(!H[k])continue;const b=((sy+dy)*w+sx+dx)*3;acc[k*3]+=wt*I[b];acc[k*3+1]+=wt*I[b+1];acc[k*3+2]+=wt*I[b+2];wac[k]+=wt}}}
    for(let k=0;k<N;k++)if(H[k]&&wac[k]>0){I[k*3]=acc[k*3]/wac[k];I[k*3+1]=acc[k*3+1]/wac[k];I[k*3+2]=acc[k*3+2]/wac[k]}
    for(const t of T)dist[t]=pd(t,nnf[t],1e30);
  }
  return nnf;
}

/* =================== AI CHẠY NGAY TRONG TRÌNH DUYỆT ===================
   onnxruntime-web, gói WebGPU: máy có card đồ họa hỗ trợ WebGPU thì chạy trên card (nhanh gấp khoảng 10 lần),
   không thì tự chạy bằng CPU. Mô hình tải một lần, kiểm tra mã băm SHA-256 rồi lưu đệm trong trình duyệt.
   Không tải được (mất mạng, trình duyệt cũ) thì dùng cách dự phòng, không chặn việc nhập hàng. */
const ORT_BASE="https://cdn.jsdelivr.net/npm/onnxruntime-web@1.30.0/dist/",ORT_SRI="sha384-6BOUZhMpgaXRZBIj89pTWET0c7xcMe1yHACreuaBy2kUZwLd2tzCmv7MzwZccHYH";
const HF="https://huggingface.co/";
const MODELS={
  /* vẽ lại nền chỗ watermark: LaMa (Suvorov và cs., WACV 2022, giấy phép Apache 2.0), bản nén trọng số 37 MB.
     Giỏi nối tiếp đường thẳng, gạch lát, hoa văn lặp lại. */
  lama:{name:"LaMa",gpu:true,sha:"4e3b78a253eb4abf21896811c928ffa91214b916e5d6ced24cecdd7999b4aaa1",extra:{session:{disable_quant_qdq:"1"}},
    src:[HF+"othytenk/lama-int4-int8/resolve/b52ebb642126086fe3da1524a3b1d7629ae4c6a9/lama_int4_int8_r4.onnx","/models/lama_int4_int8_r4.onnx"]},
  /* dự phòng khi không chạy được LaMa, và để nới nền hai bên khi cắt khung: MI-GAN (Picsart, ICCV 2023, giấy phép MIT), 28 MB */
  migan:{name:"MI-GAN",gpu:false,sha:"6f1f3530a1a2324b19752018ce756088b07973cda8d7d890034ace5c8a48c40b",
    src:[HF+"andraniksargsyan/migan/resolve/406830d0fa60666da0071c342ad2fbc8f30c5c64/migan_pipeline_v2.onnx","/models/migan_pipeline_v2.onnx"]},
  /* dò vùng có chữ: PP-OCRv5 mobile det (PaddlePaddle, giấy phép Apache 2.0), 4,8 MB */
  tdet:{name:"PP-OCRv5 det",gpu:true,sha:"a431985659dc921974177a95adcfbb90fd9e51989a5e04d70d0b75f597b6e61d",
    src:[HF+"PaddlePaddle/PP-OCRv5_mobile_det_onnx/resolve/e6f4fa85f00e168c862bc462aebca69eef9b3d3d/inference.onnx","/models/ppocrv5_mobile_det.onnx"]}
};
function loadScript(src,sri,glob){return new Promise((ok,no)=>{if(glob&&window[glob])return ok();const s=document.createElement("script");s.src=src;if(sri){s.integrity=sri;s.crossOrigin="anonymous"}s.onload=()=>ok();s.onerror=()=>no(new Error("script "+src));document.head.appendChild(s)})}
const hexOf=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,"0")).join("");
async function fetchModel(M){
  let cache=null;try{cache=await caches.open("feelia-models-v1")}catch(e){}
  const key="https://feelia-model.invalid/"+M.sha;
  if(cache){try{const r=await cache.match(key);if(r)return await r.arrayBuffer()}catch(e){}}
  for(const u of M.src){try{const r=await fetch(u);if(!r.ok)continue;const b=await r.arrayBuffer();
      if(window.crypto&&crypto.subtle&&hexOf(await crypto.subtle.digest("SHA-256",b))!==M.sha)continue;
      if(cache)try{await cache.put(key,new Response(b))}catch(e){}
      return b}catch(e){}}
  throw new Error("model");
}
let ORTP=null,GPUP=null;
function ortLib(){return ORTP||(ORTP=loadScript(ORT_BASE+"ort.webgpu.min.js",ORT_SRI,"ort").then(()=>{const o=window.ort;o.env.wasm.wasmPaths=ORT_BASE;return o}).catch(e=>{ORTP=null;throw e}))}
const gpuOk=()=>GPUP||(GPUP=(async()=>{try{return!!(navigator.gpu&&await navigator.gpu.requestAdapter())}catch(e){return false}})());
/* Phiên chạy mô hình. Mỗi mô hình chạy một lượt một lúc (các ảnh xử lý song song phải xếp hàng).
   Card đồ họa lỗi giữa chừng thì chuyển sang CPU và chạy lại lượt đó. */
const SP={},SOFF={};let MKQ=Promise.resolve();
function getSess(k){
  if(SOFF[k])return Promise.resolve(null);
  return SP[k]||(SP[k]=(async()=>{const M=MODELS[k],ort=await ortLib(),buf=await fetchModel(M);
    /* tạo phiên lần lượt từng mô hình (tạo song song trên card đồ họa dễ lỗi) */
    const mk=ep=>{const j=MKQ.then(()=>ort.InferenceSession.create(new Uint8Array(buf),Object.assign({executionProviders:[ep],graphOptimizationLevel:"all"},M.extra?{extra:M.extra}:{})));MKQ=j.catch(()=>{});return j};
    let s=null,ep="wasm";
    if(M.gpu&&await gpuOk()){try{s=await mk("webgpu");ep="webgpu"}catch(e){console.warn("FAIMG: "+M.name+" WebGPU unavailable: "+(e&&e.message||e))}}
    if(!s)s=await mk("wasm");
    let q=Promise.resolve();
    const S={get ep(){return ep},run(feeds){const j=q.then(async()=>{try{return await s.run(feeds)}catch(e){if(ep!=="webgpu")throw e;
        console.warn("FAIMG: "+M.name+" WebGPU run failed, using CPU: "+(e&&e.message||e));s=await mk("wasm");ep="wasm";return s.run(feeds)}});q=j.catch(()=>{});return j}};
    return S})().catch(e=>{console.warn("FAIMG: model "+k+" unavailable",e);SP[k]=null;SOFF[k]=true;return null}));
}
const aiSession=()=>getSess("migan");
/* nạp sẵn mô hình cho việc nhập hàng loạt */
function warm(){getSess("tdet");getSess("lama");detector()}

/* Điền chỗ M=1 bằng MI-GAN, chia thành các khung 512×512 ở đúng độ phân giải gốc. Trả về false nếu AI không dùng được.
   o.off=false: không hiệu chỉnh màu ở mép (hiệu chỉnh làm loang quầng sáng khi mép lỗ cắt ngang đường kẻ rõ nét). */
async function aiFill(D,w,h,M,opt){
  const s=await aiSession();if(!s)return false;const ort=await ortLib(),WS=512,mg=48,corr=!(opt&&opt.off===false);
  const{out}=comps(M,w,h);if(!out.length)return true;
  /* gom các mảng gần nhau vào chung khung; mảng quá to thì chia ô */
  const wins=[],lim=WS-2*mg;
  for(const c of out.sort((a,b)=>a.y0-b.y0||a.x0-b.x0)){
    if(c.x1-c.x0+1>lim||c.y1-c.y0+1>lim){for(let y=c.y0;y<=c.y1;y+=lim-32)for(let x=c.x0;x<=c.x1;x+=lim-32)wins.push({x0:x,y0:y,x1:Math.min(c.x1,x+lim-1),y1:Math.min(c.y1,y+lim-1)});continue}
    let put=false;for(const W of wins){const x0=Math.min(W.x0,c.x0),y0=Math.min(W.y0,c.y0),x1=Math.max(W.x1,c.x1),y1=Math.max(W.y1,c.y1);if(x1-x0+1<=lim&&y1-y0+1<=lim){Object.assign(W,{x0,y0,x1,y1});put=true;break}}
    if(!put)wins.push({x0:c.x0,y0:c.y0,x1:c.x1,y1:c.y1})}
  const best=new Float32Array(w*h).fill(-1),R=Float32Array.from(D),Mx=dilate(M,w,h,2);
  for(const W of wins){
    const ww=Math.min(WS,w),wh=Math.min(WS,h),wx=clamp(Math.round((W.x0+W.x1+1)/2-ww/2),0,w-ww),wy=clamp(Math.round((W.y0+W.y1+1)/2-wh/2),0,h-wh),n=ww*wh;
    const img=new Uint8Array(3*n),msk=new Uint8Array(n);
    for(let y=0;y<wh;y++)for(let x=0;x<ww;x++){const i=(wy+y)*w+wx+x,k=y*ww+x;for(let c=0;c<3;c++)img[c*n+k]=clamp(Math.round(D[i*3+c]),0,255);msk[k]=Mx[i]?0:255}
    let o;try{o=(await s.run({image:new ort.Tensor("uint8",img,[1,3,wh,ww]),mask:new ort.Tensor("uint8",msk,[1,1,wh,ww])})).result.data}catch(e){console.warn("FAIMG: AI run failed",e&&e.message||e);return false}
    /* hiệu chỉnh màu ở mép: lệch giữa ảnh thật và ảnh AI trên vành 2 điểm quanh lỗ, nội suy mịn vào trong lỗ */
    const off=new Float32Array(n*3),Hm=new Uint8Array(n);
    if(corr){for(let y=0;y<wh;y++)for(let x=0;x<ww;x++){const i=(wy+y)*w+wx+x,k=y*ww+x;if(M[i])Hm[k]=1;else if(Mx[i])for(let c=0;c<3;c++)off[k*3+c]=D[i*3+c]-o[c*n+k]}
      harmonicFill(off,ww,wh,3,Hm,30)}
    for(let y=0;y<wh;y++)for(let x=0;x<ww;x++){const i=(wy+y)*w+wx+x;if(!M[i])continue;const k=y*ww+x,dd=Math.min(x,y,ww-1-x,wh-1-y);
      if(dd>best[i]){best[i]=dd;for(let c=0;c<3;c++)R[i*3+c]=clamp(o[c*n+k]+off[k*3+c],0,255)}}
    await tick()}
  const left=new Uint8Array(w*h);let nl=0;for(let i=0;i<w*h;i++)if(M[i]&&best[i]<0){left[i]=1;nl++}
  D.set(R);if(nl)complete(D,w,h,left);
  return true;
}

/* Vẽ lại chỗ M=1 bằng LaMa. Mỗi cụm chỗ trống một khung vuông, lấy rộng thêm 64 điểm làm ngữ cảnh. Cụm vừa khung 512
   thì chạy đúng độ phân giải gốc; cụm to hơn thì thu khung về 512 (tối đa 2 lần); to nữa thì chia ô 512 làm lần lượt,
   ô sau thấy phần ô trước đã vẽ. Trả về false nếu không chạy được. */
async function lamaFill(D,w,h,M){
  const S=await getSess("lama");if(!S)return false;const ort=await ortLib(),WS=512,mg=64;
  const{out}=comps(M,w,h);if(!out.length)return true;
  const ext=k=>Math.max(k.x1-k.x0+1,k.y1-k.y0+1)+2*mg,cl=[];
  for(const c of out.sort((a,b)=>a.y0-b.y0||a.x0-b.x0)){let put=false;
    for(const k of cl){const u={x0:Math.min(k.x0,c.x0),y0:Math.min(k.y0,c.y0),x1:Math.max(k.x1,c.x1),y1:Math.max(k.y1,c.y1)};
      if(ext(u)<=Math.max(WS,1.3*ext(k))&&ext(u)<=2*WS){Object.assign(k,u);put=true;break}}
    if(!put)cl.push({x0:c.x0,y0:c.y0,x1:c.x1,y1:c.y1})}
  const wins=[];
  for(const k of cl){const e=ext(k);
    if(e<=2*WS){wins.push({cs:Math.max(WS,e),cx:(k.x0+k.x1+1)/2,cy:(k.y0+k.y1+1)/2,tile:false});continue}
    const st=WS-2*mg;for(let y=k.y0-mg;y<k.y1+mg;y+=st)for(let x=k.x0-mg;x<k.x1+mg;x+=st)wins.push({cs:WS,cx:x+WS/2,cy:y+WS/2,tile:true})}
  const Mx=dilate(M,w,h,2),left=Uint8Array.from(M),n=WS*WS;
  for(const W of wins){
    const cw=Math.min(W.cs,w),ch=Math.min(W.cs,h),cx=clamp(Math.round(W.cx-cw/2),0,w-cw),cy=clamp(Math.round(W.cy-ch/2),0,h-ch);
    let any=false;for(let y=cy;y<cy+ch&&!any;y++)for(let x=cx;x<cx+cw;x++)if(left[y*w+x]){any=true;break}if(!any)continue;
    /* ảnh và mặt nạ đưa vào mô hình (mặt nạ: chỗ còn trống, nới 1 điểm; chỗ ô trước đã vẽ coi như đã biết) */
    const img=new Float32Array(3*n),msk=new Float32Array(n),same=cw===WS&&ch===WS,hole=i=>Mx[i]&&!(M[i]&&!left[i]);
    if(same){for(let y=0;y<WS;y++)for(let x=0;x<WS;x++){const i=(cy+y)*w+cx+x,k=y*WS+x;img[k]=D[i*3]/255;img[n+k]=D[i*3+1]/255;img[2*n+k]=D[i*3+2]/255;msk[k]=hole(i)?1:0}}
    else{const src=cnv(cw,ch),sg=g2d(src),id=sg.createImageData(cw,ch);
      for(let y=0;y<ch;y++)for(let x=0;x<cw;x++){const i=(cy+y)*w+cx+x,j=(y*cw+x)*4;id.data[j]=D[i*3];id.data[j+1]=D[i*3+1];id.data[j+2]=D[i*3+2];id.data[j+3]=255}
      sg.putImageData(id,0,0);const t=drawTo(src,WS,WS),td=g2d(t).getImageData(0,0,WS,WS).data,sx=cw/WS,sy=ch/WS;
      for(let k=0;k<n;k++){img[k]=td[k*4]/255;img[n+k]=td[k*4+1]/255;img[2*n+k]=td[k*4+2]/255}
      for(let y=0;y<WS;y++){const ya=Math.floor(y*sy),yb=Math.min(ch-1,Math.ceil((y+1)*sy)-1);for(let x=0;x<WS;x++){const xa=Math.floor(x*sx),xb=Math.min(cw-1,Math.ceil((x+1)*sx)-1);let m=0;
        for(let yy=ya;yy<=yb&&!m;yy++)for(let xx=xa;xx<=xb;xx++)if(hole((cy+yy)*w+cx+xx)){m=1;break}msk[y*WS+x]=m}}}
    let o;try{const r=await S.run({image:new ort.Tensor("float32",img,[1,3,WS,WS]),mask:new ort.Tensor("float32",msk,[1,1,WS,WS])});o=(r.output||Object.values(r)[0]).data}
    catch(e){console.warn("FAIMG: LaMa run failed",e&&e.message||e);return false}
    let get;
    if(same)get=(x,y,c)=>o[c*n+y*WS+x];
    else{const oc=cnv(WS,WS),og=g2d(oc),oi=og.createImageData(WS,WS);for(let k=0;k<n;k++){oi.data[k*4]=o[k];oi.data[k*4+1]=o[n+k];oi.data[k*4+2]=o[2*n+k];oi.data[k*4+3]=255}
      og.putImageData(oi,0,0);const bd=g2d(drawTo(oc,cw,ch)).getImageData(0,0,cw,ch).data;get=(x,y,c)=>bd[(y*cw+x)*4+c]}
    /* ô chia nhỏ: chỉ lấy phần giữa ô (cách mép ô 32 điểm, trừ mép ảnh), phần sát mép để ô sau vẽ với đủ ngữ cảnh */
    const e0=W.tile?mg/2:0;
    for(let y=0;y<ch;y++)for(let x=0;x<cw;x++){const i=(cy+y)*w+cx+x;if(!left[i])continue;
      if(e0&&((x<e0&&cx>0)||(y<e0&&cy>0)||(x>=cw-e0&&cx+cw<w)||(y>=ch-e0&&cy+ch<h)))continue;
      for(let c=0;c<3;c++)D[i*3+c]=clamp(get(x,y,c),0,255);left[i]=0}
    await tick()}
  let nl=0;for(let i=0;i<w*h;i++)if(left[i])nl++;if(nl)complete(D,w,h,left);
  return true;
}
/* Chỗ trống nằm giữa nền trơn (tường, trời, phông studio: quanh lỗ không có đường nét sắc nào cắt qua) thì nội suy mịn
   màu nền rồi rắc hạt nhiễu giống ảnh: sạch hơn AI, vốn đôi khi vẽ thêm vệt mờ trên nền trơn. Trả về mặt nạ các chỗ còn lại. */
function smoothFill(D,w,h,M){
  const{lab,out}=comps(M,w,h);if(!out.length)return M;
  const Y=new Float32Array(w*h);for(let i=0;i<w*h;i++)Y[i]=lum(D[i*3],D[i*3+1],D[i*3+2]);const Bl=blur(Y,w,h,1,2),rest=Uint8Array.from(M),Sm=new Uint8Array(w*h);let any=false;
  for(const c of out){const x0=Math.max(0,c.x0-8),y0=Math.max(0,c.y0-8),x1=Math.min(w-1,c.x1+8),y1=Math.min(h-1,c.y1+8),bw=x1-x0+1,bh=y1-y0+1,m=new Uint8Array(bw*bh);
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)if(lab[y*w+x]===c.id)m[(y-y0)*bw+x-x0]=1;
    const Dd=edt(m,bw,bh),gv=[],dv=[];
    for(let y=y0+1;y<y1;y++)for(let x=x0+1;x<x1;x++){const k=(y-y0)*bw+x-x0;if(Dd[k]<9||Dd[k]>36||M[y*w+x])continue;const i=y*w+x;
      gv.push(Math.max(Math.abs(Y[i+1]-Y[i-1]),Math.abs(Y[i+w]-Y[i-w]))/2);dv.push(Math.abs(Y[i]-Bl[i]))}
    if(gv.length<20)continue;
    /* nền trơn: nét sắc nhất quanh lỗ yếu, vân nền nhỏ */
    if(pct(gv,.995)<9&&pct(dv,.5)<2.2){for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)if(lab[y*w+x]===c.id){Sm[y*w+x]=1;rest[y*w+x]=0}any=true;c.ns=1.25*pct(dv,.5)}}
  if(!any)return rest;
  harmonicFill(D,w,h,3,Sm,40);
  /* hạt nhiễu cùng độ lớn với nền quanh lỗ (lọc nhẹ cho giống hạt ảnh JPEG) */
  const nz=new Float32Array(w*h);for(let i=0;i<w*h;i++)if(Sm[i])nz[i]=(rnd()+rnd()+rnd()-1.5)*2;const Nb=blur(nz,w,h,1,.7);
  for(const c of out){if(!c.ns)continue;for(let y=c.y0;y<=c.y1;y++)for(let x=c.x0;x<=c.x1;x++){const i=y*w+x;if(!Sm[i]||lab[i]!==c.id)continue;const v=Nb[i]*c.ns*1.6;for(let k=0;k<3;k++)D[i*3+k]=clamp(D[i*3+k]+v,0,255)}}
  return rest;
}
/* vẽ lại chỗ trống: nền trơn thì nội suy mịn; còn lại LaMa, không được thì MI-GAN, cuối cùng vá mảng (PatchMatch) */
async function fillHole(D,w,h,M,o){
  const R=o&&o.smooth===false?M:smoothFill(D,w,h,M);let left=0;for(let i=0;i<R.length;i++)if(R[i]){left=1;break}if(!left)return"smooth";
  if(!(o&&o.ai===false)){if(await lamaFill(D,w,h,R))return"lama";if(await aiFill(D,w,h,R,{off:false}))return"ai"}
  complete(D,w,h,R,o);return"pm";
}
/* vẽ lại các chỗ M=1 trên canvas: chia thành các khung (ít nhất 512×512 nếu ảnh đủ to) quanh từng cụm, chỉ đọc/ghi phần đó */
async function fillCanvas(c,M){
  const W=c.width,H=c.height,{out}=comps(M,W,H);if(!out.length)return"";
  let rs=out.map(o=>{const cx=(o.x0+o.x1+1)/2,cy=(o.y0+o.y1+1)/2,hw=Math.max(256,(o.x1-o.x0+1)/2+80),hh=Math.max(256,(o.y1-o.y0+1)/2+80);
    return{x0:Math.max(0,Math.floor(cx-hw)),y0:Math.max(0,Math.floor(cy-hh)),x1:Math.min(W,Math.ceil(cx+hw)),y1:Math.min(H,Math.ceil(cy+hh))}});
  for(let ch=true;ch;){ch=false;
    for(let i=0;i<rs.length&&!ch;i++)for(let j=i+1;j<rs.length&&!ch;j++){const a=rs[i],b=rs[j];
      if(a.x0<b.x1&&b.x0<a.x1&&a.y0<b.y1&&b.y0<a.y1){rs[i]={x0:Math.min(a.x0,b.x0),y0:Math.min(a.y0,b.y0),x1:Math.max(a.x1,b.x1),y1:Math.max(a.y1,b.y1)};rs.splice(j,1);ch=true}}}
  const how=new Set();
  for(const r of rs){const w=r.x1-r.x0,h=r.y1-r.y0,m=new Uint8Array(w*h);let any=false;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(M[(r.y0+y)*W+r.x0+x]){m[y*w+x]=1;any=true}
    if(!any)continue;const D=readRGB(c,r.x0,r.y0,w,h);how.add(await fillHole(D,w,h,m));writeRGB(c,D,r.x0,r.y0,w,h,m)}
  return how.has("pm")?"pm":how.has("ai")?"ai":how.has("lama")?"lama":"smooth";
}

/* =================== TÌM WATERMARK TRÊN TỪNG ẢNH ===================
   1. Dò vùng có chữ bằng PP-OCRv5 ở hai cỡ ảnh (bắt cả chữ nhỏ lẫn chữ to).
   2. Trong từng vùng: tìm màu chữ (nét chữ là thứ "lạ" so với nền quanh vùng), lấy ruột nét gần đúng màu chữ, nới theo
      nét mảnh và viền khử răng cưa, thêm quầng làm nét và vệt nén JPEG quanh chữ. Mặt nạ chỉ gồm các nét, không xóa cả vùng.
   3. Chữ chèn thêm (watermark) có màu "tinh khiết": trắng, đen gần tuyệt đối hoặc màu rực đồng đều. Chữ chụp trong ảnh
      (in trên áo, nhãn móc treo, biển hiệu) màu ngả theo ánh sáng nên được giữ lại. Chữ nằm trên người mẫu cũng giữ lại.
   4. Nhiều ảnh cùng nhà sỉ: cùng một watermark lặp lại y hệt nên được ghép với nhau; lấy hình nét chung của nhóm (bỏ phần
      dính vào vật thật như chao đèn, khe đá) và bù phần nét mảnh mà ảnh nền rối không bắt được. */
const lum=(r,g,b)=>.299*r+.587*g+.114*b;
function pct(arr,q){if(!arr.length)return 0;const s=Float32Array.from(arr).sort();return s[Math.min(s.length-1,Math.max(0,Math.floor(s.length*q)))]}
/* bản đồ xác suất có chữ, ảnh thu về cạnh dài L (bội 32) */
async function detRun(c,L){
  const S=await getSess("tdet");if(!S)return null;const ort=await ortLib();
  const W=c.width,H=c.height,s=L/Math.max(W,H),dw=Math.max(32,Math.round(W*s/32)*32),dh=Math.max(32,Math.round(H*s/32)*32);
  const d=g2d(drawTo(c,dw,dh)).getImageData(0,0,dw,dh).data,n=dw*dh,x=new Float32Array(3*n);
  for(let i=0;i<n;i++){const j=i*4;x[i]=(d[j+2]/255-.485)/.229;x[n+i]=(d[j+1]/255-.456)/.224;x[2*n+i]=(d[j]/255-.406)/.225}
  let P;try{const r=await S.run({x:new ort.Tensor("float32",x,[1,3,dh,dw])});P=Object.values(r)[0].data}catch(e){console.warn("FAIMG: text detector failed",e&&e.message||e);return null}
  return{P,dw,dh,sx:W/dw,sy:H/dh,W,H,L};
}
/* các vùng chữ: mảng xác suất > 0,3, điểm trung bình >= 0,5; khung nới ra như cách DB (diện tích*2/chu vi) */
function detRegions(det){
  const{P,dw,dh,sx,sy,W,H}=det,N=dw*dh,M=new Uint8Array(N);for(let i=0;i<N;i++)M[i]=P[i]>.3?1:0;
  const{lab,out}=comps(M,dw,dh),acc=new Float64Array(out.length+2);for(let i=0;i<N;i++)if(lab[i])acc[lab[i]]+=P[i];
  det.lab=lab;const R=[];
  for(const c of out){if(c.n<8)continue;const sc=acc[c.id]/c.n;if(sc<.5)continue;
    const bw=c.x1-c.x0+1,bh=c.y1-c.y0+1,d=c.n*2/(2*(bw+bh));
    R.push({x0:Math.max(0,(c.x0-d)*sx),y0:Math.max(0,(c.y0-d)*sy),x1:Math.min(W,(c.x1+1+d)*sx),y1:Math.min(H,(c.y1+1+d)*sy),sc,parts:[{det,id:c.id}],kh:(bh+2*d)*sy})}
  return R;
}
function mergeRegions(A){
  A=A.slice();
  for(let ch=true;ch;){ch=false;
    for(let i=0;i<A.length&&!ch;i++)for(let j=i+1;j<A.length&&!ch;j++){const a=A[i],b=A[j];
      const ix=Math.max(0,Math.min(a.x1,b.x1)-Math.max(a.x0,b.x0)),iy=Math.max(0,Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0));
      if(ix*iy>.3*Math.min((a.x1-a.x0)*(a.y1-a.y0),(b.x1-b.x0)*(b.y1-b.y0))){
        A[i]={x0:Math.min(a.x0,b.x0),y0:Math.min(a.y0,b.y0),x1:Math.max(a.x1,b.x1),y1:Math.max(a.y1,b.y1),sc:Math.max(a.sc,b.sc),parts:a.parts.concat(b.parts),kh:Math.min(a.kh,b.kh)};A.splice(j,1);ch=true}}}
  return A;
}
async function findText(c){const a=await detRun(c,1600);if(!a)return null;const b=await detRun(c,960);return mergeRegions(detRegions(a).concat(b?detRegions(b):[]))}

/* lọc hình thái xám, cửa sổ vuông 2r+1 (hàng đợi đơn điệu, O(n)) */
function mfilt(src,w,h,r,isMax){
  const tmp=new Float32Array(w*h),out=new Float32Array(w*h),q=new Int32Array(Math.max(w,h)+4);
  const pass=(S,D,len,cnt,stride,step)=>{for(let k=0;k<cnt;k++){const o=k*stride;let qh=0,qt=0,nx=0;
    for(let x=0;x<len;x++){const hi=Math.min(len-1,x+r);
      while(nx<=hi){const v=S[o+nx*step];if(isMax)while(qt>qh&&v>=S[o+q[qt-1]*step])qt--;else while(qt>qh&&v<=S[o+q[qt-1]*step])qt--;q[qt++]=nx;nx++}
      while(q[qh]<x-r)qh++;D[o+x*step]=S[o+q[qh]*step]}}};
  pass(src,tmp,w,h,w,1);pass(tmp,out,h,w,1,w);return out;
}
const opening=(Y,w,h,r)=>mfilt(mfilt(Y,w,h,r,false),w,h,r,true);
const closing=(Y,w,h,r)=>mfilt(mfilt(Y,w,h,r,true),w,h,r,false);
/* lấp các lỗ kín (không thông ra mép khung); maxA: chỉ lấp lỗ nhỏ hơn diện tích này */
function fillHoles(M,w,h,maxA){
  const inv=new Uint8Array(w*h);for(let i=0;i<inv.length;i++)inv[i]=M[i]?0:1;const{lab,out}=comps(inv,w,h),keep=new Uint8Array(out.length+2);
  for(let x=0;x<w;x++){keep[lab[x]]=1;keep[lab[(h-1)*w+x]]=1}for(let y=0;y<h;y++){keep[lab[y*w]]=1;keep[lab[y*w+w-1]]=1}
  if(maxA)for(const c of out)if(c.n>maxA)keep[c.id]=1;
  const o=Uint8Array.from(M);for(let i=0;i<o.length;i++)if(inv[i]&&!keep[lab[i]])o[i]=1;return o}
/* điểm ảnh I = alpha*màu chữ C + (1-alpha)*nền B: trả về [alpha, phần lệch khỏi đường nối C-B (theo |C-B|)] */
function proj(I,C,B,i){const v0=C[0]-B[i*3],v1=C[1]-B[i*3+1],v2=C[2]-B[i*3+2],vv=v0*v0+v1*v1+v2*v2;if(vv<100)return[0,99];
  const u0=I[i*3]-B[i*3],u1=I[i*3+1]-B[i*3+1],u2=I[i*3+2]-B[i*3+2],a=(u0*v0+u1*v1+u2*v2)/vv;return[a,Math.hypot(u0-a*v0,u1-a*v1,u2-a*v2)/Math.sqrt(vv)]}
function cropOf(a,D8,W){const n=a.w*a.h,I=new Float32Array(n*3),Yl=new Float32Array(n);
  for(let y=0;y<a.h;y++)for(let x=0;x<a.w;x++){const j=((a.Y0+y)*W+a.X0+x)*4,i=y*a.w+x;I[i*3]=D8[j];I[i*3+1]=D8[j+1];I[i*3+2]=D8[j+2];Yl[i]=lum(D8[j],D8[j+1],D8[j+2])}
  a.I=I;a.Yl=Yl}

/* Tách nét chữ trong một vùng. reg: khung chữ (x0,y0,x1,y1), cao chữ kh; parts: vùng xác suất của bộ dò chữ;
   hoặc mask: vùng chủ shop tô tay (mảng cỡ ảnh). Trả về hình nét (core), ruột nét (seed), màu chữ và các đặc trưng. */
function analyze(D8,W,H,reg,opt){
  opt=opt||{};
  const th=Math.max(6,reg.kh),pad=Math.round(clamp(th*.8,12,90));
  const X0=Math.max(0,Math.floor(reg.x0)-pad),Y0=Math.max(0,Math.floor(reg.y0)-pad),X1=Math.min(W,Math.ceil(reg.x1)+pad),Y1=Math.min(H,Math.ceil(reg.y1)+pad);
  const w=X1-X0,h=Y1-Y0,n=w*h;if(w<4||h<4)return null;const a0={X0,Y0,w,h};cropOf(a0,D8,W);const I=a0.I,Yl=a0.Yl;
  const K=new Uint8Array(n),U=new Uint8Array(n);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const gx=X0+x+.5,gy=Y0+y+.5,i=y*w+x;
    if(reg.mask){if(reg.mask[(Y0+y)*W+X0+x]){U[i]=1;K[i]=1}continue}
    if(gx>=reg.x0&&gx<reg.x1&&gy>=reg.y0&&gy<reg.y1)U[i]=1;
    if(reg.parts)for(const p of reg.parts){const d=p.det,dx=Math.floor(gx/d.sx),dy=Math.floor(gy/d.sy);if(dx>=0&&dy>=0&&dx<d.dw&&dy<d.dh&&d.lab[dy*d.dw+dx]===p.id){K[i]=1;break}}
    else if(U[i])K[i]=1}
  /* nền cục bộ đã bỏ nét mảnh: mở (chữ sáng), đóng (chữ tối) */
  const r=clamp(Math.round(th*.2),2,20);
  const Op=opening(Yl,w,h,r),Cl=closing(Yl,w,h,r),TH=new Float32Array(n),BH=new Float32Array(n);
  for(let i=0;i<n;i++){TH[i]=Yl[i]-Op[i];BH[i]=Cl[i]-Yl[i]}
  /* chữ sáng hay tối: nét chữ là điểm "lạ", sáng hơn P99 hoặc tối hơn P1 của vành nền quanh khung (bỏ vùng chữ khác) */
  const Ud0=dilate(U,w,h,2),ring=[],oth=(opt.others||[]).filter(o=>o!==reg);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;if(Ud0[i])continue;const gx=X0+x+.5,gy=Y0+y+.5;let skip=false;
    for(const o of oth)if(gx>=o.x0-2&&gx<o.x1+2&&gy>=o.y0-2&&gy<o.y1+2){skip=true;break}if(!skip)ring.push(Yl[i])}
  const rHi=pct(ring,.99),rLo=pct(ring,.01);let nb=0,nd=0,eb=0,ed=0;
  for(let i=0;i<n;i++)if(K[i]){if(Yl[i]>rHi+3){nb++;eb+=Yl[i]-rHi}else if(Yl[i]<rLo-3){nd++;ed+=rLo-Yl[i]}}
  const tk=[],bk=[];for(let i=0;i<n;i++)if(K[i]){tk.push(TH[i]);bk.push(BH[i])}
  const t95=pct(tk,.95),b95=pct(bk,.95);
  let pol=opt.pol||0;if(!pol){if(nb+nd>=6&&Math.max(eb,ed)>1.5*Math.min(eb,ed))pol=eb>ed?1:-1;else pol=t95>=b95?1:-1}
  const S=pol>0?TH:BH,s95=pol>0?t95:b95;if(s95<6)return null;
  /* màu chữ: trung vị các điểm tương phản mạnh nhất trong thân chữ, ưu tiên điểm "lạ" so với vành */
  let strong=[];for(let i=0;i<n;i++)if(K[i]&&S[i]>=.6*s95&&(pol>0?Yl[i]>rHi:Yl[i]<rLo))strong.push(i);
  if(strong.length<8){strong=[];for(let i=0;i<n;i++)if(K[i]&&S[i]>=.75*s95)strong.push(i)}
  if(!strong.length)return null;
  strong.sort((p,q)=>pol*(Yl[q]-Yl[p]));strong=strong.slice(0,Math.max(8,Math.ceil(strong.length*.5)));
  const C=[0,1,2].map(k=>pct(strong.map(i=>I[i*3+k]),.5));
  const Bc=new Float32Array(n*3);for(let k=0;k<3;k++){const chn=new Float32Array(n);for(let i=0;i<n;i++)chn[i]=I[i*3+k];const o=pol>0?opening(chn,w,h,r):closing(chn,w,h,r);for(let i=0;i<n;i++)Bc[i*3+k]=o[i]}
  /* ruột nét (rất gần màu chữ) làm hạt giống; điểm pha giữa màu chữ và nền chỉ nhận khi nối liền hạt giống và không xa quá
     gMax điểm (đi theo nét mảnh, không lan theo khe đá, hoa văn ren) */
  const sLo=Math.max(6,.22*s95),dCf=i=>Math.hypot(I[i*3]-C[0],I[i*3+1]-C[1],I[i*3+2]-C[2]);
  const tauS=clamp(1.6*pct(strong.map(dCf),.8)+6,14,42),Ue=dilate(U,w,h,Math.max(2,Math.round(th*.12)));
  const seed=new Uint8Array(n),weak=new Uint8Array(n),Kz=dilate(K,w,h,Math.max(3,Math.round(th*.12)));
  for(let i=0;i<n;i++){if(!Ue[i])continue;const d=dCf(i);if(d<tauS&&S[i]>=sLo&&proj(I,C,Bc,i)[0]>.55)seed[i]=1}
  /* nền ngay dưới chữ trơn thì bắt cả nét tóc rất mảnh, rất nhạt; nền nhiều vân (ren, đá) thì giữ ngưỡng chặt */
  const BlR=blur(Yl,w,h,1,1.2),sdl=dilate(seed,w,h,3),trv=[];for(let i=0;i<n;i++)if(U[i]&&!sdl[i])trv.push(Math.abs(Yl[i]-BlR[i]));
  const aW=pct(trv,.75)<2.5?.22:.35;
  for(let i=0;i<n;i++){if(!Ue[i]||seed[i]||!Kz[i])continue;const[al,res]=proj(I,C,Bc,i);if(al>aW&&res<.45&&S[i]>=Math.min(sLo,.5*s95*al+4))weak[i]=1}
  /* vùng tô tay (không có bộ dò chữ khoanh thân chữ): chỉ nới sát ruột nét */
  const gMax=opt.brush?4:clamp(Math.round(th*.6),6,60);
  let M1=Uint8Array.from(seed);{let front=[];for(let i=0;i<n;i++)if(seed[i])front.push(i);
    for(let g=0;g<gMax&&front.length;g++){const nf=[];for(const j of front){const x=j%w;for(const k of[x>0?j-1:-1,x<w-1?j+1:-1,j-w,j+w,x>0?j-w-1:-1,x<w-1?j-w+1:-1,x>0?j+w-1:-1,x<w-1?j+w+1:-1]){if(k<0||k>=n||M1[k]||!weak[k])continue;M1[k]=1;nf.push(k)}}front=nf}}
  /* bỏ mảnh quá nhỏ, mảnh nằm phần lớn ngoài khung chữ (vật thật trong ảnh) */
  {const Uo=dilate(U,w,h,Math.max(2,Math.round(th*.06))),minIn=reg.mask?.3:.7;const{lab,out}=comps(M1,w,h),inside=new Int32Array(out.length+2),bad=new Uint8Array(out.length+2);
    for(let i=0;i<n;i++)if(lab[i]&&Uo[i])inside[lab[i]]++;
    for(const o of out)if(o.n<5||inside[o.id]<minIn*o.n)bad[o.id]=1;for(let i=0;i<n;i++)if(lab[i]&&bad[lab[i]])M1[i]=0}
  for(let i=0;i<n;i++)if(seed[i]&&!M1[i])seed[i]=0;
  /* nhãn nền đặc quanh chữ (vd mã hàng "Sn177" trên miếng trắng): nền sát nét chữ đồng màu, màu đậm, có viền bao quanh
     -> xóa cả miếng nhãn */
  let plate=false,pc=null;
  {const bandP=dilate(M1,w,h,6),inP=dilate(M1,w,h,2),bp=[];for(let i=0;i<n;i++)if(bandP[i]&&!inP[i]&&U[i])bp.push(i);
    if(bp.length>20){const P=[0,1,2].map(k=>pct(bp.map(i=>I[i*3+k]),.5)),cd=i=>Math.hypot(I[i*3]-P[0],I[i*3+1]-P[1],I[i*3+2]-P[2]),dev=pct(bp.map(cd),.7);
      const lp=lum(P[0],P[1],P[2]),sat=Math.max(...P)-Math.min(...P);
      if(dev<12&&(lp>=232||lp<=40||sat>=90)){const tol=Math.max(14,2.2*dev),R=new Uint8Array(n),st=[];for(const i of bp)if(cd(i)<tol){R[i]=1;st.push(i)}
        while(st.length){const j=st.pop(),x=j%w;for(const k of[x>0?j-1:-1,x<w-1?j+1:-1,j-w,j+w]){if(k<0||k>=n||R[k]||M1[k])continue;if(cd(k)<tol){R[k]=1;st.push(k)}}}
        let nr=0,bord=0,bx0=w,by0=h,bx1=-1,by1=-1,nU0=0;for(let i=0;i<n;i++)nU0+=U[i];
        for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;if(!R[i]&&!M1[i])continue;nr++;if(x<bx0)bx0=x;if(x>bx1)bx1=x;if(y<by0)by0=y;if(y>by1)by1=y;
          if(R[i]&&((x===0&&X0>0)||(y===0&&Y0>0)||(x===w-1&&X0+w<W)||(y===h-1&&Y0+h<H)))bord++}
        if(bord<3&&nr/((bx1-bx0+1)*(by1-by0+1))>.6&&nr<4*nU0){plate=true;pc=P;const Mp=new Uint8Array(n);for(let i=0;i<n;i++)Mp[i]=R[i]||M1[i]?1:0;M1=fillHoles(Mp,w,h)}}}}
  /* chính nét chữ là miếng đặc (chữ sáng chính là nền nhãn): lấp lỗ bên trong (chữ tối trên nhãn) */
  if(!plate){const{out}=comps(M1,w,h);for(const o of out){const bw=o.x1-o.x0+1,bh=o.y1-o.y0+1;if(o.n>.75*bw*bh&&Math.min(bw,bh)>=Math.max(12,th*.45)){plate=true;pc=C;break}}
    if(plate)M1=fillHoles(M1,w,h)}
  /* hình màu rực dính liền chữ (cờ, biểu tượng cảm xúc, logo nhỏ): màu rực khác hẳn nền, gọn, sát nét chữ */
  if(!opt.brush){let m1=0;for(let i=0;i<n;i++)m1+=M1[i];
    if(m1>=20){const chr=i=>Math.max(I[i*3],I[i*3+1],I[i*3+2])-Math.min(I[i*3],I[i*3+1],I[i*3+2]);
      const rc=[];for(let i=0;i<n;i++)if(!Ud0[i])rc.push(chr(i));const cth=Math.max(70,pct(rc,.97)+40);
      const zone=dilate(U,w,h,Math.max(3,Math.round(th*.4))),Fm=new Uint8Array(n);for(let i=0;i<n;i++)if(zone[i]&&!M1[i]&&chr(i)>=cth)Fm[i]=1;
      const near=dilate(M1,w,h,Math.max(4,Math.round(th*.4))),{lab,out}=comps(Fm,w,h);
      for(const o of out){const bw=o.x1-o.x0+1,bh=o.y1-o.y0+1;if(o.n<20||o.n>.8*m1||o.n<.35*bw*bh)continue;let touch=false;
        for(let y=o.y0;y<=o.y1&&!touch;y++)for(let x=o.x0;x<=o.x1;x++){const i=y*w+x;if(lab[i]===o.id&&near[i]){touch=true;break}}
        if(!touch)continue;const Mo=new Uint8Array(n);for(let y=o.y0;y<=o.y1;y++)for(let x=o.x0;x<=o.x1;x++){const i=y*w+x;if(lab[i]===o.id)Mo[i]=1}
        const Mf2=fillHoles(dilate(Mo,w,h,2),w,h);for(let i=0;i<n;i++)if(Mf2[i])M1[i]=1}}}
  /* đặc trưng */
  let n1=0,nU=0,cx=0,cy=0;for(let i=0;i<n;i++){if(U[i])nU++;if(M1[i]){n1++;cx+=i%w;cy+=(i/w)|0}}
  if(!n1)return null;
  const E=edt(Uint8Array.from(M1,v=>v?0:1),w,h),wv=[];for(let i=0;i<n;i++)if(M1[i])wv.push(Math.sqrt(E[i]));
  /* ruột nét dày (cách mép từ 2 điểm) để đo độ đồng màu; nét mảnh quá thì bỏ qua phép đo này */
  const Es=edt(Uint8Array.from(seed,v=>v?0:1),w,h),cv=[];for(let i=0;i<n;i++)if(seed[i]&&Es[i]>=4)cv.push(i);const use=cv.length>=30?cv:strong;
  const pur=pol>0?pct(use.map(i=>Yl[i]),.9):pct(use.map(i=>Yl[i]),.1),uni=cv.length>=30?pct(cv.map(dCf),.5):0,sw=2*pct(wv,.9);
  const Bl=blur(Yl,w,h,1,1.2),far=dilate(M1,w,h,3),tv=[];for(let i=0;i<n;i++)if(U[i]&&!far[i])tv.push(Math.abs(Yl[i]-Bl[i]));
  const chroma=Math.max(...C)-Math.min(...C),lumC=lum(C[0],C[1],C[2]),uniS=pct(strong.map(dCf),.5);
  /* "tinh khiết": chữ trắng/đen (xám trung tính) gần tuyệt đối, hoặc màu rực đồng đều; nhãn đặc thì xét cả màu nhãn */
  const pureTxt=(pol>0&&lumC>=238&&chroma<=24)||(pol<0&&((lumC<=26&&chroma<=26)||(lumC<=42&&chroma<=16)))||chroma>=110;
  /* nhãn đặc: bản thân miếng nhãn đồng màu, màu đậm, có viền đã là dấu hiệu mạnh; chữ trên nhãn chỉ cần trung tính, tương phản rõ */
  const pure=plate?((pureTxt||(chroma<=16&&Math.abs(lumC-lum(pc[0],pc[1],pc[2]))>=120))&&uniS<=16&&(lum(pc[0],pc[1],pc[2])>=232||lum(pc[0],pc[1],pc[2])<=40||Math.max(...pc)-Math.min(...pc)>=90))
    :(uni<=14&&pureTxt&&(pol>0?pur>=246:pur<=(chroma<=16?30:14)));
  let bx0=w,by0=h,bx1=-1,by1=-1;for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(M1[y*w+x]){if(x<bx0)bx0=x;if(x>bx1)bx1=x;if(y<by0)by0=y;if(y>by1)by1=y}
  /* chữ chèn thêm có mép sắc: đi ra 2 điểm từ ruột nét là gần hết độ tương phản. Đèn sáng, vệt nắng, vải bóng thì
     mép loang dần (edge thấp). nc: số mảnh ruột nét (chữ thường có nhiều nét rời, đèn sáng thường là một cục) */
  let es=0,en=0;
  for(let y=6;y<h-6;y++)for(let x=6;x<w-6;x++){const i=y*w+x;if(!seed[i])continue;let best=-1;
    for(const[dx,dy]of[[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]){if(seed[i+dy*w+dx])continue;
      /* độ chênh đi ra 2 điểm so với độ chênh đi ra 6 điểm (lúc đã chắc chắn ra tới nền) */
      const j2=i+2*dy*w+2*dx,j6=i+6*dy*w+6*dx;if(M1[j6])continue;const full=Math.abs(Yl[i]-Yl[j6]);if(full<20)continue;best=Math.max(best,Math.min(1.2,Math.abs(Yl[i]-Yl[j2])/full))}
    if(best<0)continue;es+=best;en++}
  const edge=en?es/en:0;let nc=0;{const{out}=comps(seed,w,h);for(const o of out)if(o.n>=4)nc++}
  return{X0,Y0,w,h,I,Yl,seed,core:M1,C:C.map(Math.round),pol,plate,pc:pc?pc.map(Math.round):null,pure,n1,th:Math.round(th),sc:reg.sc||1,edge,nc,
    swr:sw/th,fill:n1/Math.max(1,nU),tex:pct(tv,.5),mw:bx1-bx0+1,mh:by1-by0+1,mcx:X0+(bx0+bx1+1)/2,mcy:Y0+(by0+by1+1)/2,gx:X0+cx/n1,gy:Y0+cy/n1,
    box:{x0:reg.x0,y0:reg.y0,x1:reg.x1,y1:reg.y1}};
}
/* Từ hình nét -> mặt nạ cuối: viền khử răng cưa, quầng làm nét và vệt nén JPEG quanh chữ (tới 6 điểm, trong khối 8×8). */
function finalize(a,base){
  const{w,h,I,Yl,C}=a,n=w*h,B0=a.plate?fillHoles(base,w,h):base;
  const B2=Float32Array.from(I);harmonicFill(B2,w,h,3,dilate(B0,w,h,3));
  const band=dilate(B0,w,h,3),M2=Uint8Array.from(B0);
  for(let i=0;i<n;i++){if(!band[i]||B0[i])continue;const[al,res]=proj(I,C,B2,i);if(al>.1&&res<.5)M2[i]=1}
  const HB=6,B3=Float32Array.from(I);harmonicFill(B3,w,h,3,dilate(M2,w,h,HB+1));
  const yb=i=>lum(B3[i*3],B3[i*3+1],B3[i*3+2]),rIn=dilate(M2,w,h,HB+3),rOut=dilate(M2,w,h,HB+9),dv=[];for(let i=0;i<n;i++)if(rOut[i]&&!rIn[i])dv.push(Math.abs(Yl[i]-yb(i)));
  const thr=Math.max(3.5,2.5*Math.max(1.2,pct(dv,.6))),D2=edt(M2,w,h),M3=Uint8Array.from(M2);
  for(let i=0;i<n;i++){if(M2[i]||D2[i]>HB*HB)continue;if(Math.abs(Yl[i]-yb(i))>thr)M3[i]=1}
  /* mép mặt nạ liền và trơn: đóng khe hở 3 điểm, lấp lỗ nhỏ (mép lởm chởm để lọt đốm tối làm AI vẽ lan thành vệt) */
  const M4=fillHoles(erode(dilate(M3,w,h,3),w,h,3),w,h,Math.max(30,.15*a.th*a.th));for(let i=0;i<n;i++)if(M2[i])M4[i]=1;
  /* nhãn đặc: nới thêm 6 điểm để lấy hết mép mờ và bóng đổ (còn sót mép, AI tưởng là một vật và vẽ lại miếng nhãn) */
  return dilate(M4,w,h,a.plate?6:1);
}

/* ---------- so nhiều ảnh: ghép các vùng cùng một watermark ---------- */
function listOf(M){const L=[];for(let i=0;i<M.length;i++)if(M[i])L.push(i);return L}
/* độ khớp hình nét của b với a khi dịch b đi (dx,dy) theo tọa độ ảnh, dung sai 1 điểm; tìm thô bước 2 rồi tinh */
function alignScore(a,b,R){
  if(a.plate!==b.plate)return null;
  if(a.plate){if(Math.hypot(a.pc[0]-b.pc[0],a.pc[1]-b.pc[1],a.pc[2]-b.pc[2])>45)return null}
  else{if(a.pol!==b.pol||Math.hypot(a.C[0]-b.C[0],a.C[1]-b.C[1],a.C[2]-b.C[2])>45)return null}
  /* hình quá đơn giản (cúc áo, đốm sáng) dễ trùng nhau tình cờ: không ghép */
  if(a.n1<250||b.n1<250||Math.max(a.mw,a.mh)<24||Math.max(b.mw,b.mh)<24||a.n1>2.2*b.n1||b.n1>2.2*a.n1)return null;
  const rw=a.mw/b.mw,rh=a.mh/b.mh;if(rw<.7||rw>1.43||rh<.7||rh>1.43)return null;
  a._D=a._D||dilate(a.core,a.w,a.h,1);b._D=b._D||dilate(b.core,b.w,b.h,1);const La=a._L||(a._L=listOf(a.core)),Lb=b._L||(b._L=listOf(b.core));
  const hit=(L,src,dst,dx,dy,st)=>{let c=0,t=0;for(let q=0;q<L.length;q+=st){const i=L[q],x=i%src.w,y=(i-x)/src.w,X=src.X0+x-dx-dst.X0,Y=src.Y0+y-dy-dst.Y0;t++;if(X>=0&&Y>=0&&X<dst.w&&Y<dst.h&&dst._D[Y*dst.w+X])c++}return[c,t]};
  const sc=(dx,dy,st)=>{const p=hit(Lb,b,a,dx,dy,st),q=hit(La,a,b,-dx,-dy,st);return(p[0]+q[0])/(p[1]+q[1])};
  let best=null;const st=Math.max(1,Math.floor((La.length+Lb.length)/3000));
  for(const[ox,oy]of[[Math.round(b.mcx-a.mcx),Math.round(b.mcy-a.mcy)],[Math.round(b.gx-a.gx),Math.round(b.gy-a.gy)]])
    for(let dy=oy-R;dy<=oy+R;dy+=2)for(let dx=ox-R;dx<=ox+R;dx+=2){const s=sc(dx,dy,st);if(!best||s>best.s)best={s,dx,dy}}
  const c0=best;best={s:sc(c0.dx,c0.dy,1),dx:c0.dx,dy:c0.dy};
  for(let dy=c0.dy-2;dy<=c0.dy+2;dy++)for(let dx=c0.dx-2;dx<=c0.dx+2;dx++){if(dx===c0.dx&&dy===c0.dy)continue;const s=sc(dx,dy,1);if(s>best.s)best={s,dx,dy}}
  return best;
}
const alignR=(a,b)=>clamp(Math.round(.25*Math.min(a.mh,b.mh)),6,30);
/* các vùng (khác ảnh) khớp nhau từ 72% thì cùng nhóm */
function groupInstances(all){
  const par=all.map((_,i)=>i),find=i=>par[i]===i?i:(par[i]=find(par[i]));
  for(let i=0;i<all.length;i++)for(let j=i+1;j<all.length;j++){if(all[i].img===all[j].img)continue;
    const s=alignScore(all[i].a,all[j].a,alignR(all[i].a,all[j].a));if(s&&s.s>=.72)par[find(i)]=find(j)}
  const G=new Map();all.forEach((e,i)=>{const r=find(i);if(!G.has(r))G.set(r,[]);G.get(r).push(i)});
  return[...G.values()];
}
/* hình nét chung của nhóm trên lưới của vùng tham chiếu (nền trơn nhất), bỏ phiếu có trọng số theo độ trơn của nền */
function consensus(all,idx){
  const ref=idx.slice().sort((p,q)=>all[p].a.tex-all[q].a.tex)[0],A=all[ref].a,n=A.w*A.h,vote=new Float32Array(n),off=new Map();let wsum=0;off.set(ref,{dx:0,dy:0});
  for(const j of idx){if(j===ref)continue;const s=alignScore(A,all[j].a,alignR(A,all[j].a));if(s&&s.s>=.6)off.set(j,{dx:s.dx,dy:s.dy})}
  for(const[j,o]of off){const b=all[j].a,wt=(j===ref?1.5:1)/(1+b.tex/6);wsum+=wt;
    for(let y=0;y<b.h;y++)for(let x=0;x<b.w;x++){if(!b.core[y*b.w+x])continue;const X=b.X0+x-o.dx-A.X0,Y=b.Y0+y-o.dy-A.Y0;if(X>=0&&Y>=0&&X<A.w&&Y<A.h)vote[Y*A.w+X]+=wt}}
  const Wm=new Uint8Array(n);for(let i=0;i<n;i++)if(vote[i]>=.5*wsum)Wm[i]=1;
  return{ref,off,Wm};
}
/* đưa hình nét chung về lưới của vùng j */
function transfer(all,c,j){
  const A=all[c.ref].a,b=all[j].a,o=c.off.get(j),M=new Uint8Array(b.w*b.h);if(!o)return null;
  for(let y=0;y<A.h;y++)for(let x=0;x<A.w;x++){if(!c.Wm[y*A.w+x])continue;const X=A.X0+x+o.dx-b.X0,Y=A.Y0+y+o.dy-b.Y0;if(X>=0&&Y>=0&&X<b.w&&Y<b.h)M[Y*b.w+X]=1}
  return M;
}

/* =================== CÁCH DÙNG: BA BƯỚC ===================
   1. scanWm(ảnh, người): dò chữ và tách nét trên từng ảnh (không giữ dữ liệu ảnh nặng).
   2. planWm(các kết quả bước 1): so cả lô, quyết định vùng nào là watermark ("auto"), vùng nào chỉ gợi ý ("goiy").
   3. cleanWm(ảnh, kết quả bước 1): xóa các vùng "auto" (ảnh phải đúng cỡ như ở bước 1). */
async function scanWm(c,ppl){
  const W=c.width,H=c.height,regs=await findText(c);if(!regs)return null;
  const D8=g2d(c).getImageData(0,0,W,H).data,A=[];
  for(const r of regs){const a=analyze(D8,W,H,r,{others:regs});if(!a)continue;
    let onP=0;for(const p of ppl||[]){const ix=Math.max(0,Math.min(a.box.x1,p.x+p.w)-Math.max(a.box.x0,p.x)),iy=Math.max(0,Math.min(a.box.y1,p.y+p.h)-Math.max(a.box.y0,p.y));onP=Math.max(onP,ix*iy/Math.max(1,(a.box.x1-a.box.x0)*(a.box.y1-a.box.y0)))}
    a.onP=onP;delete a.I;delete a.Yl;A.push(a);await tick()}
  return{W,H,A};
}
function planWm(scans){
  const all=[];
  scans.forEach((s,img)=>{if(s)s.A.forEach((a,k)=>{a.dec="bo";a.base=null;if(a.sc>=.6&&a.n1>=20&&a.w*a.h<.25*s.W*s.H&&(a.fill<=.65||a.plate))all.push({img,k,a})})});
  for(const g of groupInstances(all)){
    const mem=g.map(i=>all[i].a),pureF=mem.filter(a=>a.pure).length/mem.length,offP=mem.filter(a=>a.onP<.3).length/mem.length,cons=g.length>=2?consensus(all,g):null;
    for(const i of g){const a=all[i].a;a.gsize=g.length;
      /* lặp lại trên nhiều ảnh: watermark nếu phần lớn là chữ "tinh khiết" và không nằm trên người mẫu;
         chỉ có trên một ảnh: phải "tinh khiết", mép sắc, không trên người mẫu, bộ dò chắc chắn, nét chữ không quá dày */
      if(g.length>=2)a.dec=pureF>=.5&&offP>=.5?"auto":"goiy";
      else{const vp=a.pure&&a.edge>=.75&&(a.plate||(a.pol>0?a.C[0]+a.C[1]+a.C[2]>=750:a.C[0]+a.C[1]+a.C[2]<=30));
        /* khung người mẫu là hình chữ nhật thô (gồm cả nền quanh người): chữ trắng/đen tuyệt đối, mép rất sắc được chạm khung nhiều hơn */
        /* phải là nhãn, hoặc có từ 3 nét rời trở lên (chữ thật nhiều chữ cái; vệt phản chiếu trên kim loại, bóng đèn chỉ một hai cục) */
        const txt=a.plate||(a.nc>=3&&a.n1>=120&&a.swr<=.65);
        a.dec=a.pure&&a.edge>=.6&&a.onP<(vp?.6:.3)&&a.sc>=.8&&txt?"auto":a.sc>=.7&&a.onP<.5?"goiy":"bo"}
      if(cons&&cons.off.has(i)){const t=transfer(all,cons,i),near=dilate(t,a.w,a.h,2),b=Uint8Array.from(t);for(let p=0;p<b.length;p++)if(a.seed[p]&&near[p])b[p]=1;a.base=b}}}
  /* dòng chữ cùng màu nằm sát một watermark chắc chắn (vd "SN" ngay trên "SHINENY STORE") là phần của watermark đó */
  for(const s of scans){if(!s)continue;
    for(let ch=true;ch;){ch=false;
      for(const r of s.A){if(r.dec==="auto"||!r.pure||r.edge<.5||r.onP>=.5)continue;
        for(const a of s.A){if(a.dec!=="auto"||a.pol!==r.pol||Math.hypot(a.C[0]-r.C[0],a.C[1]-r.C[1],a.C[2]-r.C[2])>30)continue;
          const gx=Math.max(0,Math.max(a.box.x0,r.box.x0)-Math.min(a.box.x1,r.box.x1)),gy=Math.max(0,Math.max(a.box.y0,r.box.y0)-Math.min(a.box.y1,r.box.y1));
          if(Math.max(gx,gy)<=.8*Math.min(a.th,r.th)){r.dec="auto";ch=true;break}}}}}
  for(const e of all){delete e.a._D;delete e.a._L}
  let auto=0,sugg=0;for(const s of scans)if(s)for(const a of s.A){if(a.dec==="auto")auto++;else if(a.dec==="goiy")sugg++}
  return{auto,sugg};
}
/* mặt nạ cuối của từng vùng (tọa độ trong khung vùng) */
function masksOf(c,scan,pick){
  const D8=g2d(c).getImageData(0,0,c.width,c.height).data,res=[];
  scan.A.forEach((a,k)=>{if(!pick(a,k))return;cropOf(a,D8,c.width);res.push({k,a,M:finalize(a,a.base||a.core)});delete a.I;delete a.Yl});
  return res;
}
async function cleanWm(c,scan,opt){
  opt=opt||{};const W=c.width,H=c.height;if(!scan||scan.W!==W||scan.H!==H)return{n:0};
  const list=masksOf(c,scan,opt.only?(a,k)=>opt.only.includes(k):a=>a.dec==="auto");if(!list.length)return{n:0};
  const M=new Uint8Array(W*H);for(const{a,M:m}of list)for(let y=0;y<a.h;y++)for(let x=0;x<a.w;x++)if(m[y*a.w+x])M[(a.Y0+y)*W+a.X0+x]=1;
  return{n:list.length,how:await fillCanvas(c,M)};
}
/* một ảnh lẻ (khung Chỉnh ảnh): dò và trả về các vùng kèm mặt nạ, chưa xóa gì */
async function findWm(c,ppl){
  const s=await scanWm(c,ppl);if(!s)return null;planWm([s]);
  s.R=masksOf(c,s,a=>a.dec==="auto"||a.dec==="goiy").map(({k,a,M})=>({k,dec:a.dec,X0:a.X0,Y0:a.Y0,w:a.w,h:a.h,M}));
  return s;
}

/* =================== XÓA VÙNG TÔ TAY ===================
   Trong vùng tô, tìm nét chữ như trên (nét chữ là thứ lạ so với nền quanh vùng tô) và chỉ xóa đúng các nét đó.
   Vùng tô không thấy chữ rõ (tô lên một logo hình, một vết bẩn) hoặc opt.full: xóa cả vùng tô. */
async function removeBrush(c,brush,opt){
  opt=opt||{};const W=c.width,H=c.height;let x0=W,y0=H,x1=-1,y1=-1,nb=0;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(brush[y*W+x]){nb++;if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}
  if(!nb)return{changed:false};
  let M=null,mode="full";
  if(!opt.full){
    const D8=g2d(c).getImageData(0,0,W,H).data,Bd=dilate(brush,W,H,6);
    /* 1. các dòng chữ bộ dò nhận ra trong vùng tô: tách nét như khi tự tìm (đèn, cột, vật thật trong vùng tô không phải chữ nên giữ) */
    const regs=await findText(c);
    if(regs){const mine=regs.filter(r=>{let n=0,t=0;for(let y=Math.floor(r.y0);y<Math.ceil(r.y1);y+=2)for(let x=Math.floor(r.x0);x<Math.ceil(r.x1);x+=2){t++;if(Bd[y*W+x])n++}return t&&n/t>=.3});
      for(const r of mine){const a=analyze(D8,W,H,r,{others:regs});if(!a)continue;const m=finalize(a,a.core),lim=dilate(brush,W,H,Math.max(4,Math.round(a.th*.3)));
        for(let y=0;y<a.h;y++)for(let x=0;x<a.w;x++){const i=(a.Y0+y)*W+a.X0+x;if(m[y*a.w+x]&&lim[i]){if(!M)M=new Uint8Array(W*H);M[i]=1}}}
      if(M)mode="strokes"}
    /* 2. không thấy dòng chữ nào (logo hình, ký hiệu lạ): tìm nét "lạ" so với nền quanh vùng tô, chỉ nới sát ruột nét */
    if(!M){const sw=x1-x0+3,sh=y1-y0+3,sub=new Uint8Array(sw*sh).fill(1);for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)if(brush[y*W+x])sub[(y-y0+1)*sw+x-x0+1]=0;
      const E=edt(sub,sw,sh);let em=0;for(let i=0;i<E.length;i++)if(!sub[i]&&E[i]>em)em=E[i];
      const a=analyze(D8,W,H,{x0,y0,x1:x1+1,y1:y1+1,kh:clamp(2*Math.sqrt(em),8,240),mask:brush},{brush:true});
      if(a){const cover=a.n1/nb;
        if(a.n1>=12&&cover>.015&&cover<.6){const m=finalize(a,a.core),lim=dilate(brush,W,H,4);M=new Uint8Array(W*H);
          for(let y=0;y<a.h;y++)for(let x=0;x<a.w;x++){const i=(a.Y0+y)*W+a.X0+x;if(m[y*a.w+x]&&lim[i])M[i]=1}mode="strokes"}}}}
  /* 3. vẫn không thấy nét rõ: xóa cả vùng tô */
  if(!M){M=dilate(brush,W,H,2);mode="full"}
  return{changed:true,mode,how:await fillCanvas(c,M),mask:M};
}

/* =================== CẮT KHUNG 4:5 GIỮ TRỌN NGƯỜI MẪU ===================
   Nhận diện người bằng MediaPipe (EfficientDet-Lite0, Google, giấy phép Apache 2.0), chạy trong trình duyệt. */
const MP_BASE="https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35";
const DET_MODEL=["https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite","/models/efficientdet_lite0.tflite"];
let DETP=null,DEToff=false;
function detector(){
  if(DEToff)return Promise.resolve(null);
  return DETP||(DETP=(async()=>{const mp=await import(MP_BASE+"/vision_bundle.mjs"),fs=await mp.FilesetResolver.forVisionTasks(MP_BASE+"/wasm");
    for(const u of DET_MODEL){try{return await mp.ObjectDetector.createFromOptions(fs,{baseOptions:{modelAssetPath:u,delegate:"CPU"},scoreThreshold:.3,maxResults:10,runningMode:"IMAGE",categoryAllowlist:["person"]})}catch(e){}}
    throw new Error("detector")})().catch(e=>{console.warn("FAIMG: person detector unavailable",e);DETP=null;DEToff=true;return null}));
}
/* các người trong ảnh: [{x,y,w,h,s}] theo điểm ảnh của src; null nếu không nhận diện được (không có mạng...) */
async function people(src){
  const d=await detector();if(!d)return null;
  try{const iw=src.naturalWidth||src.width,ih=src.naturalHeight||src.height,k=Math.min(1,1024/Math.max(iw,ih));let im=src;
    if(k<1)im=drawTo(src,Math.round(iw*k),Math.round(ih*k));
    return d.detect(im).detections.map(x=>({x:x.boundingBox.originX/k,y:x.boundingBox.originY/k,w:x.boundingBox.width/k,h:x.boundingBox.height/k,s:x.categories[0].score}))}
  catch(e){return null}
}
/* Kế hoạch cắt: lấy vùng [sx,sy,sw,sh] của ảnh, thêm nền pl/pr hai bên (cùng đơn vị điểm ảnh gốc) để đủ tỉ lệ.
   Thứ tự ưu tiên: không bao giờ cắt đầu; người toàn thân không vừa thì nới nền hai bên (tối đa maxPad bề ngang);
   vẫn không vừa mới cắt bớt phía chân. Người nhỏ thì phóng vào nhưng không phóng quá mức làm vỡ ảnh. */
function cropPlan(iw,ih,P,o){
  o=o||{};const RT=o.ratio||.8,MAXP=o.maxPad==null?.22:o.maxPad,outH=o.outH||1000;
  let ps=(P||[]).filter(p=>p.s>=.35&&p.w>=iw*.05&&p.h>=ih*.1);if(!ps.length)return null;
  const big=Math.max(...ps.map(p=>p.w*p.h));ps=ps.filter(p=>p.w*p.h>=big*.3);
  const plan=list=>{
    let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;for(const p of list){x0=Math.min(x0,p.x);y0=Math.min(y0,p.y);x1=Math.max(x1,p.x+p.w);y1=Math.max(y1,p.y+p.h)}
    const bw=x1-x0,bh=y1-y0,cx0=Math.max(0,x0-.04*bw),cx1=Math.min(iw,x1+.04*bw),cy0=Math.max(0,y0-.07*bh),cy1=Math.min(ih,y1+.03*bh),nw=cx1-cx0,nh=cy1-cy0,pcx=(cx0+cx1)/2;
    /* khung nhỏ nhất được phép (không phóng to quá 1,25 lần so với ảnh ra) */
    const minH=Math.min(ih,iw/RT,outH/1.25);
    const fit=(H)=>{/* khung cao H, rộng H*RT nằm trong ảnh, chứa vùng người, đặt người giữa */
      const Wd=H*RT,sx=clamp(pcx-Wd/2,Math.max(0,cx1-Wd),Math.min(iw-Wd,cx0)),sy=clamp((cy0+cy1)/2-H/2,Math.max(0,cy1-H),Math.min(ih-H,cy0));
      return{sx:clamp(sx,0,iw-Wd),sy:clamp(sy,0,ih-H),sw:Wd,sh:H,pl:0,pr:0,cut:0}};
    const Hmax=Math.min(ih,iw/RT);
    if(nh<=Hmax&&nw<=Hmax*RT){/* vừa: phóng vào cho người chiếm khoảng 90% chiều cao */
      const H=clamp(Math.max(nh/.9,nw/RT,minH),Math.min(Hmax,Math.max(nh,nw/RT)),Hmax);return fit(H)}
    if(nh>Hmax&&iw/ih<=RT){/* ảnh cao, người cao hơn khung: nới nền hai bên */
      const needW=nh*RT;let totW=needW,H=nh,cut=0;
      if((needW-iw)/needW>MAXP){totW=iw/(1-MAXP);H=totW/RT;cut=nh-H}
      const L=clamp(totW/2-pcx,0,totW-iw);
      return{sx:0,sy:cy0,sw:iw,sh:H,pl:L,pr:totW-iw-L,cut}}
    return null};
  let r=plan(ps);
  if(!r&&ps.length>1){const one=ps.slice().sort((a,b)=>b.w*b.h-a.w*a.h)[0];r=plan([one])}
  if(!r){/* người rộng hơn khung (dang tay, nằm ngang): lấy giữa người, giữ đầu */
    const p=ps.sort((a,b)=>b.w*b.h-a.w*a.h)[0],H=Math.min(ih,iw/RT),Wd=H*RT;
    r={sx:clamp(p.x+p.w/2-Wd/2,0,iw-Wd),sy:clamp(p.y-.07*p.h,0,ih-H),sw:Wd,sh:H,pl:0,pr:0,cut:0}}
  r.persons=ps.length;return r;
}
/* Nới nền hai bên trên ảnh ra (canvas c): cột [0,a) và [b,W) đang trống. Có AI thì vẽ tiếp nền (ở nửa độ phân giải
   cho nhanh), không thì kéo dài mép ảnh và làm mờ dần. */
async function padSides(c,a,b,opt){
  const W=c.width,H=c.height,g=g2d(c);if(a<=0&&b>=W)return;
  /* 1. soi gương phần ảnh sát mép rồi làm mờ mạnh: trông như nền xóa phông của chính ảnh (dùng khi không có AI,
        và làm điểm khởi đầu cho AI) */
  const D=readRGB(c,0,0,W,H),M=new Uint8Array(W*H);for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(x<a||x>=b)M[y*W+x]=1;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){if(!M[y*W+x])continue;const xs=x<a?Math.min(b-1,2*a-x):Math.max(a,2*(b-1)-x);for(let k=0;k<3;k++)D[(y*W+x)*3+k]=D[(y*W+xs)*3+k]}
  {const Bl=blur(D,W,H,3,10);for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=y*W+x;if(!M[i])continue;const d=x<a?a-x:x-b+1,t=clamp(d/8,0,1);for(let k=0;k<3;k++)D[i*3+k]=t*Bl[i*3+k]+(1-t)*D[i*3+k]}}
  /* 2. AI vẽ tiếp nền ở nửa độ phân giải */
  if(!(opt&&opt.ai===false)){const w2=Math.round(W/2),h2=Math.round(H/2),s=cnv(W,H);writeRGB(s,D,0,0,W,H);const sm=drawTo(s,w2,h2),D2=readRGB(sm,0,0,w2,h2),M2=new Uint8Array(w2*h2);
    for(let y=0;y<h2;y++)for(let x=0;x<w2;x++){const X=x*2+1;if(X<a+2||X>=b-2)M2[y*w2+x]=1}
    if(await aiFill(D2,w2,h2,M2)){writeRGB(sm,D2,0,0,w2,h2);const up=drawTo(sm,W,H),U=readRGB(up,0,0,W,H);
      /* hòa dần ở 6 điểm sát mép ảnh thật */
      for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=y*W+x;if(!M[i])continue;const d=x<a?a-x:x-b+1,t=clamp(d/6,0,1);for(let k=0;k<3;k++)D[i*3+k]=t*U[i*3+k]+(1-t)*D[i*3+k]}}}
  /* xóa phông dần: càng xa ảnh thật càng mờ, để phần nền nới thêm không có chi tiết gì gây chú ý */
  if(!(opt&&opt.bokeh===false)){const Bl=blur(D,W,H,3,6),pw=Math.max(a,W-b,1);
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=y*W+x;if(!M[i])continue;const d=x<a?a-x:x-b+1,t=Math.pow(clamp(d/pw,0,1),.7)*.9;for(let k=0;k<3;k++)D[i*3+k]=(1-t)*D[i*3+k]+t*Bl[i*3+k]}}
  /* 3. rắc hạt nhẹ cho giống ảnh chụp */
  for(let i=0;i<W*H;i++)if(M[i]){const n=(rnd()-.5)*3;for(let k=0;k<3;k++)D[i*3+k]+=n}
  writeRGB(c,D,0,0,W,H,M);
}
/* Vẽ ảnh src vào canvas ra (OW×OH) theo kế hoạch cắt; trả về true nếu đã dùng kế hoạch (có người). */
async function drawPlan(src,out,plan,opt){
  const OW=out.width,OH=out.height,g=g2d(out),tot=plan.pl+plan.sw+plan.pr,k=OW/tot;
  g.imageSmoothingEnabled=true;g.imageSmoothingQuality="high";g.fillStyle="#fff";g.fillRect(0,0,OW,OH);
  const a=Math.round(plan.pl*k),b=Math.round((plan.pl+plan.sw)*k);
  g.drawImage(src,plan.sx,plan.sy,plan.sw,plan.sh,a,0,b-a,OH);
  if(a>0||b<OW)await padSides(out,a,b,opt);
}

window.FAIMG={scanWm,planWm,cleanWm,findWm,removeBrush,warm,people,cropPlan,drawPlan,padSides,detector,aiSession,aiFill,lamaFill,fillHole,fillCanvas,complete,harmonicFill,decode,readRGB,writeRGB,drawTo,edt,dilate,erode,comps,blur,_cnv:cnv,
  _dbg:{findText,detRun,detRegions,analyze,finalize,groupInstances,consensus,transfer,alignScore,getSess,masksOf,ortLib,off:k=>{SOFF[k]=true}}};
})();
