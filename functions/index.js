const {onDocumentWritten}=require('firebase-functions/v2/firestore');
const {initializeApp}=require('firebase-admin/app');
const {getFirestore}=require('firebase-admin/firestore');
const {getMessaging}=require('firebase-admin/messaging');
initializeApp();
exports.notifyGig=onDocumentWritten({document:'gigs/{gigId}',region:'us-central1'},async event=>{
 const before=event.data.before.data(),after=event.data.after.data();
 const g=after||before;if(!g)return;
 const fields=['venue','date','time','soundcheck','status','type','list','notes'];
 if(before&&after&&fields.every(k=>before[k]===after[k]))return;
 const title=!before?'New gig added':!after?'Gig removed':before.status!==after.status&&after.status==='Confirmed'?'Gig confirmed':'Gig updated';
 const body=[g.type||'Full Band',g.venue,g.date,g.time,g.status].filter(Boolean).join(' · ');
 const db=getFirestore();const snap=await db.collection('pushTokens').get();
 const devices=snap.docs.filter(d=>d.data().token&&(!after||d.data().uid!==after.updatedBy));
 for(let i=0;i<devices.length;i+=500){const batch=devices.slice(i,i+500);const result=await getMessaging().sendEachForMulticast({tokens:batch.map(d=>d.data().token),data:{title,body,gigId:event.params.gigId}});
 await Promise.all(result.responses.map((r,j)=>['messaging/registration-token-not-registered','messaging/invalid-registration-token'].includes(r.error?.code)?batch[j].ref.delete():Promise.resolve()));}
});
const {onSchedule}=require('firebase-functions/v2/scheduler');
const {GoogleAuth,Impersonated}=require('google-auth-library');
const {createHash}=require('node:crypto');
const norm=v=>String(v||'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
exports.syncRepertoire=onSchedule({schedule:'every 5 minutes',region:'us-central1',maxInstances:1,timeoutSeconds:120,serviceAccount:'119647536689-compute@developer.gserviceaccount.com'},async()=>{
 const sourceClient=await new GoogleAuth({scopes:['https://www.googleapis.com/auth/cloud-platform']}).getClient();
 const client=new Impersonated({sourceClient,targetPrincipal:'ttl-sheet-reader@third-time-lucky-333f5.iam.gserviceaccount.com',targetScopes:['https://www.googleapis.com/auth/spreadsheets.readonly'],lifetime:600});
 const {data}=await client.request({url:'https://sheets.googleapis.com/v4/spreadsheets/1G_8wtu267vOYzDHQZz4YD5tEvOzCxH9-1_LHQVaz1eQ/values/Songs!A:C'});
 const [headers=[],...rows]=data.values||[];
 if(headers.slice(0,3).map(norm).join('|')!=='song|artist|key')throw Error('Unexpected repertoire headers');
 const db=getFirestore();
 let added=0,filled=0,skipped=0;
 await db.runTransaction(async tx=>{
 added=0;filled=0;skipped=0;
 const snap=await tx.get(db.collection('songs'));
 const existing=snap.docs.map(d=>({ref:d.ref,...d.data()}));
 for(const row of rows){
 const [Title,Artist,Key]=[0,1,2].map(i=>String(row[i]??'').trim());if(!Title)continue;
 const exact=existing.filter(s=>norm(s.Title)===norm(Title)&&norm(s.Artist)===norm(Artist));
 const sameTitle=existing.filter(s=>norm(s.Title)===norm(Title));
 const match=exact.length===1?exact[0]:!exact.length&&sameTitle.length===1&&(!norm(sameTitle[0].Artist)||!norm(Artist))?sameTitle[0]:null;
 if(match){const patch={};if(!match.Artist&&Artist)patch.Artist=Artist;if(!match.Key&&Key)patch.Key=Key;if(Object.keys(patch).length){tx.update(match.ref,patch);Object.assign(match,patch);filled++}continue}
 if(exact.length>1||sameTitle.some(s=>!norm(s.Artist))){skipped++;continue}
 const id='sheet-'+createHash('sha256').update(JSON.stringify([norm(Title),norm(Artist)])).digest('hex');
 const ref=db.collection('songs').doc(id);
 const occupied=existing.find(s=>s.ref.id===id);
 if(occupied){skipped++;console.warn('Repertoire ID already occupied; preserving existing song',id);continue;}
 const song={id,Title,Artist,Key,chart:''};tx.create(ref,song);existing.push({...song,ref});added++;
 }
 });
 console.log('Repertoire sync',{added,filled,skipped});
});
