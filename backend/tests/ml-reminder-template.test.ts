import { describe, expect, it } from 'vitest';
import { renderWocEmail, type WocEmailJob } from '../src/modules/email/email.templates';

const base: WocEmailJob = {
    id:'job',leaseToken:'lease',kind:'ML_REMINDER',
    recipient:'student@dau.ac.in',fullName:'Test Student',
    categoryName:'Machine Learning',categorySlug:'ai-ml',pathwayCode:null,
    pathwayName:null,selectionSource:null,attempt:1,
    reminderDeadline:'2026-12-31T18:29:00.000Z'
};

describe('manual ML final reminder template',()=>{
    it('includes the exact IST deadline and Track A consequence without contact details',()=>{
        const result=renderWocEmail(base,'https://mstc-woc9.vercel.app');
        for(const body of [result.text,result.html]){
            expect(body).toContain('31 December 2026');
            expect(body).toMatch(/11:59\s*pm/i);
            expect(body).toContain('IST');
            expect(body).toContain('Track A');
            expect(body).not.toContain('For any queries');
            expect(body).not.toContain('Dhanya Mankad');
            expect(body).toContain('https://mstc-woc9.vercel.app/');
        }
    });
    it('rejects missing deadlines instead of sending an incorrect reminder',()=>{
        expect(()=>renderWocEmail({...base,reminderDeadline:null},'https://mstc-woc9.vercel.app')).toThrow();
    });
    it('does not remove the contact line from ordinary allotment emails',()=>{
        const result=renderWocEmail({...base,kind:'ML_ALLOTMENT'},'https://mstc-woc9.vercel.app');
        expect(result.text).toContain('For any queries');
        expect(result.html).toContain('For any queries');
    });
});
