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