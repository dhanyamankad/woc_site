import nodemailer from 'nodemailer';
import { supabaseAdmin as db } from '../../config/supabase';
import { env } from '../../config/env';
import { renderWocEmail, WocEmailJob } from './email.templates';

type Outcome = 'SENT'|'FAILED'|'RETRY'|'UNCERTAIN';

interface SMTPError {
    code?: string;
    responseCode?: number;
    command?: string;
}

function classify(error: SMTPError): Outcome {
    const response=Number(error.responseCode||0);

    if(error.code==='EAUTH')return 'RETRY';

    if(response>=400&&response<500)return 'RETRY';
    if(response>=500&&response<600)return 'FAILED';

    if(
        error.command &&
        /^(CONN|EHLO|HELO|STARTTLS|AUTH|MAIL FROM|RCPT TO)/i.test(error.command)
    ){
        return 'RETRY';
    }

    return 'UNCERTAIN';
}

export function deliveryEnabled() {
    return process.env.WOC_EMAIL_DELIVERY_ENABLED==='true'
        && process.env.VERCEL_ENV==='production';
}

export async function processEmailQueue() {
    if(!deliveryEnabled()){
        throw new Error('Email delivery is disabled');
    }

    const password=(process.env.SMTP_PASSWORD||'').replace(/\s/g,'');
    const sender='microsoftclub@dau.ac.in';
    const dailyLimit=Number(process.env.WOC_EMAIL_DAILY_LIMIT||1000);

    if(!password||!Number.isInteger(dailyLimit)||dailyLimit<1||dailyLimit>1500){
        throw new Error('Invalid email configuration');
    }

    const transporter=nodemailer.createTransport({
        host:'smtp.gmail.com',
        port:465,
        secure:true,
        auth:{
            user:sender,
            pass:password
        },
        connectionTimeout:8000,
        greetingTimeout:8000,
        socketTimeout:12000
    });

    const deadline=Date.now()+22000;

    const stats={
        sent:0,
        failed:0,
        retried:0,
        uncertain:0,
        automaticAllotments:0
    };

    try{
        const advance=await db.rpc('advance_ml_pathway_deadlines');

        if(advance.error){
            throw new Error('Deadline processing failed');
        }

        stats.automaticAllotments=Number(advance.data||0);

        for(let i=0;i<6&&Date.now()<deadline;i++){

            const claim=await db.rpc('claim_email_job',{
                p_daily_limit:dailyLimit
            });

            if(claim.error){
                throw new Error('Email claim failed');
            }

            if(!claim.data)break;

            const job=claim.data as WocEmailJob;

            let outcome:Outcome='FAILED';
            let providerMessageId:string|null=null;
            let errorMessage:string|null=null;
            let stop=false;

            if(!/^[^@\s]+@dau\.ac\.in$/i.test(job.recipient)){
                errorMessage='Recipient is not a valid DAU email address';
            }else{
                let message:ReturnType<typeof renderWocEmail>|null=null;

                try{
                    message=renderWocEmail(job,env.appOrigin);
                }catch{
                    errorMessage='Email template generation failed';
                }

                if(message){
                    try{
                        const result=await transporter.sendMail({
                            from:{
                                name:'Team MSTC | Winter of Code 9.0',
                                address:sender
                            },
                            to:job.recipient,
                            replyTo:sender,
                            subject:message.subject,
                            text:message.text,
                            html:message.html,
                            messageId:`<woc-${job.id}@dau.ac.in>`,
                            disableFileAccess:true,
                            disableUrlAccess:true
                        });

                        if(result.accepted?.length){
                            outcome='SENT';
                            providerMessageId=result.messageId;
                        }else{
                            outcome='FAILED';
                            errorMessage='Recipient not accepted by SMTP server';
                        }

                    }catch(error){
                        const e=error as SMTPError;

                        outcome=classify(e);

                        // Store only safe diagnostic information.
                        errorMessage=[
                            e.code||'SMTP_ERROR',
                            e.responseCode||'',
                            e.command||''
                        ].join(' ').trim().slice(0,200);

                        // Avoid repeated connection/authentication failures.
                        stop=e.code==='EAUTH'||outcome==='RETRY';
                    }
                }
            }

            const finished=await db.rpc('finish_email_job',{
                p_email:job.id,
                p_lease:job.leaseToken,
                p_outcome:outcome,
                p_message_id:providerMessageId,
                p_error:errorMessage
            });

            if(finished.error||finished.data!==true){
                // Never resend after successful SMTP acceptance merely
                // because persistence of its receipt failed.
                throw new Error('Email result could not be recorded');
            }

            if(outcome==='SENT')stats.sent++;
            else if(outcome==='FAILED')stats.failed++;
            else if(outcome==='RETRY')stats.retried++;
            else stats.uncertain++;

            if(stop)break;
        }

        return stats;

    }finally{
        transporter.close();
    }
}
