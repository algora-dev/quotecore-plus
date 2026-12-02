import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import {supportTrace} from '@/app/lib/intelligence/owner-pilot/diagnostics';
import { authorize } from '@/app/lib/intelligence/owner-pilot/server';
import { OwnerIntelligence } from '@/app/components/intelligence/OwnerIntelligence';
export const dynamic='force-dynamic';export const runtime='nodejs';
export default async function Page({params,searchParams}:{params:Promise<{workspaceSlug:string}>;searchParams:Promise<{new?:string;teach?:string}>}){try{const host=(await headers()).get('host')??'',a=await authorize(host);supportTrace(a.company,host,'page-open').log('complete','ok');}catch{notFound();}const q=await searchParams;return <OwnerIntelligence exportEnabled={process.env.QC_INTELLIGENCE_DATA_EXPORT_QUALIFIED==='true'} roof3dEnabled={process.env.QC_INTELLIGENCE_ROOF_3D_QUALIFIED==='true'} workspaceSlug={(await params).workspaceSlug} startNew={q.new==='1'} startTeach={q.teach==='1'}/>;}
