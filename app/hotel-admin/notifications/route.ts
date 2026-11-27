import {NextRequest,NextResponse} from "next/server";
import {getHotelSession} from "@/app/lib/hotel-auth";
import {getHotelStaffSession} from "@/app/lib/hotel-staff-auth";
import {canStaffAccessHotelDepartment} from "@/app/lib/hotel-staff-policy";
import {hotelModuleEnabled,isHotelDepartment} from "@/app/lib/hotel-validation";
import {db} from "@/app/lib/db";
const H={"Cache-Control":"private, no-store, max-age=0","Vary":"Cookie","X-Content-Type-Options":"nosniff"};
export async function GET(req:NextRequest){
 if(!hotelModuleEnabled())return NextResponse.json({error:"Not found"},{status:404,headers:H});
 const manager=await getHotelSession();
 const staff=manager?null:await getHotelStaffSession();
 if(!manager&&!staff)return NextResponse.json({error:"Giriş tələb olunur"},{status:401,headers:H});
 const department=req.nextUrl.searchParams.get("department");
 if(department!=="ALL"&&!isHotelDepartment(department))return NextResponse.json({error:"Yanlış şöbə"},{status:400,headers:H});
 if(staff&&(department==="ALL"||!canStaffAccessHotelDepartment(staff.department,department)))
  return NextResponse.json({error:"Bu şöbəyə icazə yoxdur"},{status:403,headers:H});
 const hotelId=(manager?.hotelId??staff?.hotelId)!;
 const where=department==="ALL"?{hotelId}:{hotelId,department};
 const [count,last,lastChanged,chargeEvent,roomEvent]=await Promise.all([
  db.hotelOrder.count({where:{...where,status:"NEW"}}),
  db.hotelOrder.findFirst({where,
    orderBy:[{createdAt:"desc"},{id:"desc"}],select:{id:true,createdAt:true}}),
  db.hotelOrder.findFirst({where,
    orderBy:[{updatedAt:"desc"},{id:"desc"}],select:{id:true,updatedAt:true}}),
  department==="ALL"?db.hotelRoomChargeEvent.findFirst({where:{hotelId},orderBy:[{createdAt:"desc"},{id:"desc"}],select:{id:true,createdAt:true}}):null,
  department==="ALL"?db.hotelRoomStatusEvent.findFirst({where:{hotelId},orderBy:[{createdAt:"desc"},{id:"desc"}],select:{id:true,createdAt:true}}):null,
 ]);
 const latestMutationAt=Math.max(lastChanged?.updatedAt.getTime()??0,chargeEvent?.createdAt.getTime()??0,roomEvent?.createdAt.getTime()??0);
 return NextResponse.json({scope:hotelId,department,newCount:count,
  latestMutationAt:latestMutationAt?new Date(latestMutationAt).toISOString():null,
  latest:last?{id:last.id,createdAt:last.createdAt.toISOString()}:null,
  lastChangedAt:lastChanged?.updatedAt.toISOString()??null,
  revision:JSON.stringify([lastChanged?.id,lastChanged?.updatedAt,last?.id,chargeEvent?.id,chargeEvent?.createdAt,roomEvent?.id,roomEvent?.createdAt])},{headers:H});
}
