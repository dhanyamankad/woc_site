import { describe, expect, it } from 'vitest';
import { renderWocEmail, WocEmailJob } from '../../src/modules/email/email.templates';

const origin='https://example.com';
const initial:WocEmailJob={
  id:'example',leaseToken:'example',kind:'ML_ALLOTMENT',
  recipient:'example@dau.ac.in',fullName:'Example Student',
  categoryName:'Machine Learning',categorySlug:'ai-ml',
  communityUrl:'https://chat.whatsapp.com/SharedML',pathwayCode:null,
  pathwayName:null,selectionSource:null,attempt:1
};
describe('ML pathway emails',()=>{
  it('never includes the shared ML link in the initial email',()=>{
    for(const selected of [false,true]){
      const message=renderWocEmail({...initial,pathwayCode:selected?'A':null,pathwayName:selected?'Machine Learning Foundations':null},origin);
      expect(message.text).not.toContain('chat.whatsapp.com');
      expect(message.html).not.toContain('chat.whatsapp.com');
      expect(message.text).not.toContain('reminder');
    }
  });
  it.each(['A','B'])('includes only the current Track %s group link',(code)=>{
    const message=renderWocEmail({...initial,kind:'ML_PATHWAY_CHANGED',pathwayCode:code,pathwayName:'Example pathway',communityUrl:'https://chat.whatsapp.com/Track'+code},origin);
    expect(message.text).toContain('Track '+code);
    expect(message.html).toContain('https://chat.whatsapp.com/Track'+code);
    expect(message.text).not.toContain('SharedML');
  });
  it('rejects a missing pathway group link',()=>{
    expect(()=>renderWocEmail({...initial,kind:'ML_PATHWAY_CHANGED',communityUrl:null,pathwayCode:'A',pathwayName:'Example'},origin)).toThrow();
  });
  it.each(['backend','python','system-design'])('preserves %s allocation group links',(categorySlug)=>{
    const message=renderWocEmail({...initial,kind:'CATEGORY_ALLOTMENT',categorySlug,communityUrl:'https://chat.whatsapp.com/ExampleGroup'},origin);
    expect(message.html).toContain('https://chat.whatsapp.com/ExampleGroup');
  });
});
