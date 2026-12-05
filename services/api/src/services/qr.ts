import QRCode from "../vendor/qr/index.js";
export function pairingImage(payload:string){
  const qr=new QRCode(-1,0); // Auto-size, error correction M.
  qr.addData(payload);qr.make();
  const n=qr.getModuleCount(),cells:string[]=[];
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))cells.push("M"+(x+4)+" "+(y+4)+"h1v1h-1z");
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+(n+8)+' '+(n+8)+'" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="'+cells.join("")+'"/></svg>';
}
