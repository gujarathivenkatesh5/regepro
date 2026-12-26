import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { getBulkInvitation,getBulkBrand,recordBulkProfileEvent } from "@/lib/bulk-qr/functions";
import { ActivationWizard } from "@/components/bulk-qr/ActivationWizard";
import type { Invitation } from "@/lib/bulk-qr/rules";

export const Route=createFileRoute("/activate/$qrId")({
  staticData:{sitemap:false},validateSearch:z.object({token:z.string().max(64).default("")}),loaderDeps:({search})=>({token:search.token}),
  loader:async({params,deps})=>{
    const brand=await getBulkBrand();
    if(!deps.token||!/^[a-f0-9]{64}$/.test(deps.token)){
      return {brand,invitation:{available:false,reason:"This activation link is missing its security token. Please open the full link shared with you (including ?token=…)."} as Invitation};
    }
    const invitation=await getBulkInvitation({data:{qrId:params.qrId,token:deps.token}}).catch((e:unknown):Invitation=>({available:false,reason:e instanceof Error&&e.message?e.message:"Invitation unavailable"}));
    if(invitation.available&&invitation.activated){
      await recordBulkProfileEvent({data:{qrId:params.qrId,event:"activated_qr_rescan",channel:invitation.destination??""}}).catch(()=>undefined);
      if(invitation.destination==="google"&&invitation.googleUrl)throw redirect({href:invitation.googleUrl});
      throw redirect({to:"/qr-business/$qrId",params:{qrId:params.qrId}});
    }
    return {brand,invitation};
  },
  head:()=>({meta:[{title:"Activate your business QR — ReviewGeniePro"},{name:"description",content:"Register a Free Basic Business QR or Smart AI Review QR with ReviewGeniePro."},{property:"og:title",content:"Activate your business QR — ReviewGeniePro"},{property:"og:description",content:"Choose your business QR and securely register your business."},{property:"og:type",content:"website"},{name:"twitter:card",content:"summary"}]}),component:Page,
});
function Page(){const {brand,invitation}=Route.useLoaderData();return <ActivationWizard qrId={Route.useParams().qrId} token={Route.useSearch().token} invitation={invitation} brand={brand}/>;}