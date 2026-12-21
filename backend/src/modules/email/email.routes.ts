import { Router } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { deliveryEnabled, processEmailQueue } from './email.worker';

export const emailWorkerRouter=Router();

function validSecret(authorization:string|undefined) {
    const secret=process.env.WOC_EMAIL_WORKER_SECRET||'';

    if(secret.length<32||!authorization?.startsWith('Bearer ')){
        return false;
    }

    const supplied=Buffer.from(authorization.slice(7),'utf8');
    const expected=Buffer.from(secret,'utf8');

    return supplied.length===expected.length
        && timingSafeEqual(supplied,expected);
}

emailWorkerRouter.post('/internal/email-worker',async(req,res)=>{
    res.set('Cache-Control','private, no-store');

    if(!validSecret(req.get('authorization'))){
        res.status(403).json({error:'Forbidden'});
        return;
    }

    if(!deliveryEnabled()){
        res.status(503).json({error:'Email delivery disabled'});
        return;
    }

    try{
        const stats=await processEmailQueue();
        res.json({ok:true,...stats});
    }catch{
        console.error('WoC email worker failed');
        res.status(503).json({error:'Email worker unavailable'});
    }
});
