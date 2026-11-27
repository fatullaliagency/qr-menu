import HotelOrderWatcher from "../HotelOrderWatcher";
import { Suspense } from "react";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { Prisma } from "@prisma/client";
import { db } from "@/app/lib/db";
import { getHotelSession } from "@/app/lib/hotel-auth";
import { hotelModuleEnabled } from "@/app/lib/hotel-validation";
import { canApproveHotelRoomCharge, canVoidHotelRoomCharge } from "@/app/lib/hotel-billing-policy";
import { decideHotelRoomCharge } from "../actions";
import { hotelRoomStayKey } from "@/app/lib/hotel-stay";

export const metadata = { title: "Otel otaq hesabları", robots: { index: false, follow: false } };
export default function HotelRoomBilling() {
 return <Suspense fallback={<main className="p-8">Otaq hesabları yüklənir...</main>}><BillingContent/></Suspense>;
}
async function BillingContent() {
 if(!hotelModuleEnabled())notFound();
 const manager=await getHotelSession();
 if(!manager)redirect("/hotel-admin");
 const renderedAt=Date.now();
 const hotel=await db.hotel.findUnique({
  where:{id:manager.hotelId},select:{name:true}
 });
 if(!hotel)notFound();
 const [charges,totals,rooms,stayTotals]=await db.$transaction(async tx=>{
 const charges=await tx.hotelRoomCharge.findMany({
   where:{hotelId:manager.hotelId},
   orderBy:[{createdAt:"desc"},{id:"desc"}],
   take:100,
   include:{
    room:{select:{number:true}},
    order:{select:{status:true,department:true}},
    events:{orderBy:{createdAt:"asc"},select:{id:true,toStatus:true,createdAt:true}},
   },
  });
  const totals=await tx.hotelRoomCharge.groupBy({
   by:["status"],where:{hotelId:manager.hotelId},
   _count:{_all:true},_sum:{amount:true},
  });
  const rooms=await tx.hotelRoom.findMany({where:{hotelId:manager.hotelId},orderBy:{number:"asc"},select:{id:true,number:true,status:true,qrNonce:true}});
  const stayTotals=await tx.hotelRoomCharge.groupBy({
   by:["roomId","stayKey","status"],where:{hotelId:manager.hotelId},
   _sum:{amount:true},_max:{createdAt:true},_count:{_all:true},
  });
  return [charges,totals,rooms,stayTotals] as const;
 },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 const roomById=new Map(rooms.map(room=>[room.id,room]));
 const stayByRoom=new Map(rooms.map(room=>[room.id,hotelRoomStayKey(manager.hotelId,room.id,room.qrNonce)]));
 type StaySummary={roomId:string;stayKey:string;pending:Prisma.Decimal;approved:Prisma.Decimal;voided:Prisma.Decimal;pendingCount:number;lastAt:number};
 const emptyStay=(roomId:string,stayKey:string):StaySummary=>({roomId,stayKey,pending:new Prisma.Decimal(0),approved:new Prisma.Decimal(0),voided:new Prisma.Decimal(0),pendingCount:0,lastAt:0});
 const summaries=new Map<string,StaySummary>();
 for(const group of stayTotals){
  const key=group.roomId+":"+group.stayKey;
  const summary=summaries.get(key)??emptyStay(group.roomId,group.stayKey);
  const sum=group._sum.amount??new Prisma.Decimal(0);
  if(group.status==="PENDING"){summary.pending=summary.pending.add(sum);summary.pendingCount+=group._count._all;}
  else if(group.status==="APPROVED")summary.approved=summary.approved.add(sum);
  else summary.voided=summary.voided.add(sum);
  summary.lastAt=Math.max(summary.lastAt,group._max.createdAt?.getTime()??0);
  summaries.set(key,summary);
 }
 const active=rooms.filter(room=>room.status==="OCCUPIED").map(room=>{
  const key=stayByRoom.get(room.id)!;
  return summaries.get(room.id+":"+key)??emptyStay(room.id,key);
 });
 const activeKeys=new Set(active.map(x=>x.roomId+":"+x.stayKey));
 const other=[...summaries.values()].filter(x=>!activeKeys.has(x.roomId+":"+x.stayKey)).sort((a,b)=>b.lastAt-a.lastAt);
 const amount=(status:"PENDING"|"APPROVED"|"VOID")=>totals
  .filter(t=>t.status===status).reduce((sum,t)=>sum.add(t._sum.amount??new Prisma.Decimal(0)),new Prisma.Decimal(0)).toFixed(2);
 return <main className="min-h-screen bg-zinc-100 p-5 text-zinc-900">
  <div className="mx-auto max-w-5xl space-y-5">
   <header className="rounded-xl bg-white p-5">
    <Link href="/hotel-admin" className="text-sm text-blue-700 underline">← Otel admin</Link>
    <h1 className="mt-2 text-2xl font-bold">{hotel.name} · Otaq hesabları</h1>
    <p className="mt-2 text-sm text-amber-900">Sifarişlər otaq hesabına yazılır. Müştəri yekun məbləği oteldən çıxarkən resepsiyada ödəyir. Daxili təsdiq pulun alındığını bildirmir.</p>
    <form action="/hotel-admin/billing/export-xlsx" method="get" className="mt-4 flex flex-wrap items-end gap-3">
     <label className="text-sm">Tarixdən (UTC)<input type="date" name="from" className="mt-1 block rounded border p-2"/></label>
     <label className="text-sm">Tarixədək (UTC)<input type="date" name="to" className="mt-1 block rounded border p-2"/></label>
     <button className="rounded-lg bg-zinc-900 px-4 py-2.5 font-medium text-white">Excel hesabatını (.xlsx) yüklə</button>
    </form>
    <p className="mt-2 text-xs text-zinc-600">Əsl Excel (.xlsx) faylı yüklənir: Azərbaycan dilində sütunlar, rəngli statuslar, hesab yekunları və ayrıca texniki məlumat vərəqi. Standart son 30 gün, maksimum 31 gün və 5000 qeyd. Bu daxili hesabatdır; PMS-ə avtomatik ötürülmür.</p>
   </header>
   <HotelOrderWatcher department="ALL" renderedAt={renderedAt}/>
   <section className="space-y-3 rounded-xl bg-white p-5">
    <h2 className="text-xl font-bold">Resepsiya · Cari otaq hesabları</h2>
    <p className="text-sm text-zinc-600">Hər otağın cari qalma dövrü ayrıca hesablanır. Ləğv edilmiş xidmətlər yekuna daxil edilmir. Gözləyən xidmətlər yekun hesabdan əvvəl təsdiqlənməli və ya ləğv edilməlidir.</p>
    {active.length===0&&<p className="text-sm">Hazırda dolu otaq yoxdur.</p>}
    {active.map(stay=><article key={stay.roomId} data-current-room={roomById.get(stay.roomId)?.number} className="rounded-lg border p-4 space-y-2">
     <h3 className="font-bold">Otaq № {roomById.get(stay.roomId)?.number}</h3>
     <p data-stay-approved className="text-lg font-bold">Resepsiyada hesablaşma: {stay.approved.toFixed(2)} ₼</p>
     <p data-stay-pending>Gözləyən: {stay.pending.toFixed(2)} ₼ ({stay.pendingCount} qeyd)</p>
     <p data-stay-total>Gözləyən daxil olmaqla: {stay.approved.add(stay.pending).toFixed(2)} ₼</p>
     <p className="text-xs text-zinc-600">Ləğv: {stay.voided.toFixed(2)} ₼ · {stay.pendingCount?"Yekunlaşdırma gözlənilir":"Cari hesabda gözləyən qeyd yoxdur"}</p>
    </article>)}
    {other.length>0&&<details className="rounded-lg border p-3">
     <summary className="cursor-pointer font-medium">Digər qalma dövrləri ({other.length})</summary>
     <p className="my-2 text-xs text-zinc-600">Cari hesabla birləşdirilmir. Otaq statusu dəyişdirilibsə və ya əvvəlki qeyd varsa, resepsiya ayrıca uzlaşdırmalıdır. Son 100 dövr göstərilir.</p>
     {other.slice(0,100).map(stay=><div key={stay.roomId+":"+stay.stayKey} data-other-room={roomById.get(stay.roomId)?.number} className="border-t py-2 text-sm">
      <p className="font-medium">Otaq № {roomById.get(stay.roomId)?.number} · {stay.stayKey==="legacy"?"Əvvəlki qeyd":new Date(stay.lastAt).toLocaleString("az-AZ",{timeZone:"Asia/Baku"})}</p>
      <p>Daxili təsdiq: {stay.approved.toFixed(2)} ₼ · Gözləyən: {stay.pending.toFixed(2)} ₼ · Ləğv: {stay.voided.toFixed(2)} ₼</p>
     </div>)}
    </details>}
   </section>
   <h2 className="text-lg font-bold">Otel üzrə bütün dövrlər</h2>
   <div className="grid gap-3 sm:grid-cols-3">
    <p className="rounded-xl bg-white p-5">Gözləyən: <strong>{amount("PENDING")} ₼</strong></p>
    <p className="rounded-xl bg-white p-5">Daxili təsdiq: <strong>{amount("APPROVED")} ₼</strong></p>
    <p className="rounded-xl bg-white p-5">Ləğv: <strong>{amount("VOID")} ₼</strong></p>
   </div>
   <p className="text-xs text-zinc-600">Son 100 qeyd göstərilir; yekun məbləğlər bu otelin bütün qeydlərindən hesablanır.</p>
   {charges.map(charge=><article key={charge.id} data-charge-id={charge.id} className="space-y-3 rounded-xl bg-white p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
     <h2 className="font-bold">Otaq № {charge.room.number} · {charge.amount.toFixed(2)} ₼</h2>
     <span className="text-sm font-semibold">{charge.status==="APPROVED"?"Daxili təsdiq":charge.status==="VOID"?"Ləğv edildi":"Təsdiq gözləyir"}</span>
    </div>
    <p className="text-sm text-zinc-600">Sifariş: {charge.order.status} · {charge.order.department} · {charge.createdAt.toLocaleString("az-AZ",{timeZone:"Asia/Baku"})}</p>
    <p className="text-xs text-zinc-500">Qalma dövrü: {charge.stayKey==="legacy"?"Əvvəlki qeyd (uzlaşdırılmalıdır)":charge.stayKey}</p>
    {canApproveHotelRoomCharge(charge.order.status,charge.status)&&<form action={decideHotelRoomCharge}>
      <input type="hidden" name="chargeId" value={charge.id}/><input type="hidden" name="decision" value="APPROVED"/>
      <button className="rounded-lg bg-emerald-800 px-4 py-2 font-medium text-white">Otaq hesabını təsdiqlə</button>
    </form>}
    {canVoidHotelRoomCharge(charge.status)&&<form action={decideHotelRoomCharge}>
      <input type="hidden" name="chargeId" value={charge.id}/><input type="hidden" name="decision" value="VOID"/>
      <button className="rounded-lg border px-4 py-2 text-sm">Gözləyən qeydi ləğv et</button>
    </form>}
    <details><summary className="cursor-pointer text-xs">Audit tarixçəsi</summary>
     <ul className="mt-2 text-xs text-zinc-600">{charge.events.map(e=><li key={e.id}>{e.toStatus} · {e.createdAt.toLocaleString("az-AZ",{timeZone:"Asia/Baku"})}</li>)}</ul>
    </details>
   </article>)}
   {charges.length===0&&<p className="rounded-xl bg-white p-5">Hələ otaq hesabı qeydi yoxdur.</p>}
  </div>
 </main>;
}
