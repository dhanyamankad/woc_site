export type EmailKind =
    | 'CATEGORY_ALLOTMENT'
    | 'ML_ALLOTMENT'
    | 'ML_REMINDER'
    | 'ML_PATHWAY_CHANGED'
    | 'ML_DEFAULT_ASSIGNED';

export interface WocEmailJob {
    id: string;
    leaseToken: string;
    kind: EmailKind;
    recipient: string;
    fullName: string;
    categoryName: string;
    categorySlug: string;
    communityUrl?: string | null;
    pathwayCode: string | null;
    pathwayName: string | null;
    selectionSource: string | null;
    attempt: number;
    reminderDeadline?: string | null;
}

function escapeHtml(value: string) {
    return value.replace(/[&<>"']/g,char=>({
        '&':'&amp;',
        '<':'&lt;',
        '>':'&gt;',
        '"':'&quot;',
        "'":'&#39;'
    }[char]!));
}

export function renderWocEmail(job: WocEmailJob, origin: string) {
    const firstName=job.fullName.trim().split(/\s+/)[0]||'there';
    const url=new URL('/',origin).href;

    let subject='';
    let heading='';
    let paragraphs:string[]=[];
    let action='Access your dashboard';
    let options=false;

    switch(job.kind){

        case 'CATEGORY_ALLOTMENT':

            subject='Your Winter of Code 9.0 Category Allotment is Confirmed!';
            heading='Your journey begins.';

            paragraphs=[
                `Congratulations! You have been allotted ${job.categoryName} for Winter of Code 9.0.`,
                'Your personalised dashboard is where you can access your learning resources, checkpoints, mentors and upcoming evaluations.',
                'Get ready to learn, explore and build something extraordinary.'
            ];
            break;


        case 'ML_ALLOTMENT':

            subject="You're In! Your Machine Learning Allotment | WoC 9.0";
            heading='Welcome to Machine Learning.';

            if(job.pathwayName){
                paragraphs=[
                    'Congratulations! You have been allotted the Machine Learning category.',
                    `Your confirmed pathway is Track ${job.pathwayCode} — ${job.pathwayName}.`,
                    'Access your personalised dashboard to begin your learning journey. Your pathway group link will be provided in a separate confirmation email.'
                ];
            }else{
                paragraphs=[
                    'Congratulations! You have been allotted the Machine Learning category for Winter of Code 9.0.',
                    'You now have the freedom to choose between two specialised learning pathways.',
                    'Both pathways hold equal importance. There is no priority system or preference ranking.',
                    'Please review the options carefully and confirm your preferred pathway on the dashboard within 24 hours of this notification.',
                    'After 24 hours, Team MSTC will manually allot Track A to participants who have not selected a pathway.',
                    'Your pathway confirmation email will include the WhatsApp group link after your selection.'
                ];

                options=true;
                action='Choose your pathway';
            }
            break;


        case 'ML_REMINDER': {
            subject='Final Reminder: ML Subtrack Selection | WoC 9.0';
            heading='Final reminder: choose your subtrack.';
            if(!job.reminderDeadline || !Number.isFinite(Date.parse(job.reminderDeadline))) {
                throw new Error('Missing final selection deadline');
            }
            const deadline = new Intl.DateTimeFormat('en-IN',{
                timeZone:'Asia/Kolkata',day:'numeric',month:'long',year:'numeric',
                hour:'numeric',minute:'2-digit',hour12:true
            }).format(new Date(job.reminderDeadline)) + ' IST';
            paragraphs=[
                'Your ML subtrack selection is still pending.',
                `Please confirm your preferred subtrack by ${deadline}.`,
                'If you do not select a subtrack before the deadline, you will be allotted Track A — Machine Learning Foundations by default.'
            ];
            action='Confirm your subtrack';
            break;
        }


        case 'ML_DEFAULT_ASSIGNED':

            subject='Your Machine Learning Pathway Has Been Allotted | WoC 9.0';
            heading='Your pathway is confirmed.';

            paragraphs=[
                'Your pathway selection window has closed.',
                'As no selection was received, you have been automatically allotted Track A — Machine Learning Foundations.',
                'Your pathway-specific resources, checkpoints and evaluations will be available through your dashboard.',
                'If you require a change, please contact Team MSTC.'
            ];
            break;


        case 'ML_PATHWAY_CHANGED':

            subject='Your Machine Learning Pathway Is Confirmed | WoC 9.0';
            heading='Your pathway is confirmed.';

            paragraphs=[
                `Your current pathway is Track ${job.pathwayCode} — ${job.pathwayName}.`,
                'Your dashboard will now reflect the resources, checkpoints and evaluations belonging to this pathway.',
                'Join the official WhatsApp group for your confirmed pathway using the link below.',
                'Please sign in to continue your Winter of Code journey.'
            ];
            break;
    }

    if(!subject){
        throw new Error('Unknown email template');
    }

    let communityUrl: string | null = null;

    if ((job.kind === 'CATEGORY_ALLOTMENT' && job.categorySlug !== 'ai-ml') ||
        job.kind === 'ML_PATHWAY_CHANGED' || job.kind === 'ML_DEFAULT_ASSIGNED') {
        try {
            const invite = new URL(job.communityUrl || '');

            if (invite.protocol === 'https:' &&
                invite.hostname === 'chat.whatsapp.com' &&
                !invite.username && !invite.password &&
                !invite.port &&
                /^\/[A-Za-z0-9]+\/?$/.test(invite.pathname)) {
                communityUrl = invite.href;
            }
        } catch {
            // No valid WhatsApp invitation configured.
        }
    }

    if ((job.kind === 'ML_PATHWAY_CHANGED' || job.kind === 'ML_DEFAULT_ASSIGNED') &&
        (!communityUrl || !job.pathwayName || !job.pathwayCode)) {
        throw new Error('Missing pathway confirmation details or WhatsApp group link');
    }

    const groupLabel = job.kind === 'CATEGORY_ALLOTMENT' ? 'category' : 'pathway';
    const pathwayText=options
        ? [
            '',
            'TRACK A — MACHINE LEARNING FOUNDATIONS',
            'Foundations, Dataset Understanding, EDA and Machine Learning.',
            '',
            'TRACK B — NEURAL NETWORKS',
            'Deep Learning, Neural Networks and LLM Accuracy & Performance Evaluation.'
        ]
        : [];

    const text=[
        'MSTC | WINTER OF CODE 9.0',
        '',
        `Hey ${firstName},`,
        '',
        ...paragraphs,
        ...pathwayText,
        '',
        `${action}: ${url}`,
        ...(communityUrl ? [`MANDATORY ACTION REQUIRED: Joining your allotted ${groupLabel}'s WhatsApp group is compulsory. Please join immediately: ${communityUrl}`] : []),
        '',
        ...(job.kind === 'ML_REMINDER' ? [] : ['For any queries, contact:\nDhanya Mankad - +91 6355875545']),
        'Happy coding!',
        'Team MSTC',
        'Winter of Code 9.0'
    ].join('\n\n');

    const pathwaysHtml=options?`
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
        <tr><td style="padding:18px;background:#153b33;border:1px solid #81b8a5;border-radius:8px;">
          <p style="color:#e3bd78;font-size:12px;margin:0 0 8px;font-weight:bold;">TRACK A</p>
          <h2 style="color:#fff8ea;font-size:20px;margin:0 0 10px;">Machine Learning Foundations</h2>
          <p style="color:#d2e2d8;line-height:1.6;margin:0;">
            Foundations, Dataset Understanding, Exploratory Data Analysis and Machine Learning.
          </p>
        </td></tr>
        <tr><td height="12"></td></tr>
        <tr><td style="padding:18px;background:#153b33;border:1px solid #81b8a5;border-radius:8px;">
          <p style="color:#e3bd78;font-size:12px;margin:0 0 8px;font-weight:bold;">TRACK B</p>
          <h2 style="color:#fff8ea;font-size:20px;margin:0 0 10px;">Neural Networks</h2>
          <p style="color:#d2e2d8;line-height:1.6;margin:0;">
            Deep Learning, Neural Networks and LLM Accuracy &amp; Performance Evaluation.
          </p>
        </td></tr>
      </table>`:'';

    const html=`
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#e9efeb;font-family:Arial,sans-serif;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#e9efeb;">
<tr><td align="center" style="padding:24px 10px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;background:#0d2925;border-radius:12px;">
<tr><td style="padding:30px 26px;border-bottom:1px solid #cfac7066;">
<p style="font-size:13px;letter-spacing:3px;color:#e3bd78;font-weight:bold;margin:0 0 12px;">MSTC</p>
<h1 style="color:#fff8ea;font-size:34px;line-height:1.1;margin:0;">WINTER OF CODE <span style="color:#e3bd78;">9.0</span></h1>
</td></tr>
<tr><td style="padding:28px 26px;color:#fff8ea;font-size:16px;line-height:1.65;">
<h2 style="font-size:26px;line-height:1.2;margin:0 0 24px;color:#fff8ea;">${escapeHtml(heading)}</h2>
<p>Hey ${escapeHtml(firstName)},</p>
${paragraphs.map(p=>`<p style="margin:0 0 16px;">${escapeHtml(p)}</p>`).join('')}
${pathwaysHtml}
<table role="presentation" cellspacing="0" cellpadding="0" style="margin:26px 0;">
<tr><td bgcolor="#ae3047" style="border-radius:6px;">
<a href="${escapeHtml(url)}" style="display:inline-block;padding:15px 23px;color:#ffffff;text-decoration:none;font-weight:bold;">
${escapeHtml(action)} &rarr;
</a>
</td></tr></table>
<p style="font-size:13px;color:#b9cfc3;">If the button does not open, visit <a href="${escapeHtml(url)}" style="color:#e3bd78;overflow-wrap:anywhere;">${escapeHtml(url)}</a>.</p>
${communityUrl ? `
<div style="margin:26px 0;padding:18px;background:#153b33;border:1px solid #81b8a5;border-radius:8px;">
<p style="margin:0 0 12px;color:#fff8ea;font-weight:bold;">Mandatory: Join your official WhatsApp group</p>
<p style="margin:0 0 16px;color:#d2e2d8;">Joining your allotted ${groupLabel}'s WhatsApp group is compulsory for all Winter of Code 9.0 participants. All important announcements, instructions, deadlines and mentor communications will be shared through this group. Please join immediately upon receiving this email.</p>
<table role="presentation" cellspacing="0" cellpadding="0">
<tr><td bgcolor="#e3bd78" style="border-radius:6px;">
<a href="${escapeHtml(communityUrl)}" style="display:inline-block;padding:13px 18px;color:#0d2925;text-decoration:none;font-weight:bold;">Join WhatsApp Group &rarr;</a>
</td></tr></table>
<p style="font-size:13px;color:#b9cfc3;margin:12px 0 0;">If the button does not open, visit <a href="${escapeHtml(communityUrl)}" style="color:#e3bd78;overflow-wrap:anywhere;">${escapeHtml(communityUrl)}</a>.</p>
</div>` : ''}
${job.kind === 'ML_REMINDER' ? '' : `<p style="margin:26px 0 12px;color:#fff8ea;"><strong>For any queries, contact:</strong><br>Dhanya Mankad &ndash; <a href="tel:+916355875545" style="color:#e3bd78;">+91 6355875545</a></p>`}
<p style="margin-top:26px;">Happy coding!<br><strong style="color:#e3bd78;">Team MSTC</strong></p>
</td></tr>
<tr><td style="padding:22px 26px;border-top:1px solid #cfac7066;color:#b9cfc3;font-size:12px;">
Winter of Code 9.0 · MSTC · Dhirubhai Ambani University<br>
Official participant notification
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

    return {subject,text,html};
}

