(() => {
'use strict';
function download(name,blob){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);}
function csv(name,rows){const cell=v=>{let s=String(v??'');if(/^[\s\u0000-\u001f]*[=+@-]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};download(name+'.csv',new Blob(['\ufeff'+rows.map(r=>r.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));}
const enc=new TextEncoder();
const xml=v=>String(v??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
function crc(a){let c=0xffffffff;for(const b of a){c^=b;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
function zip(files){const chunks=[],central=[];let offset=0,size=0;for(const [name,txt] of Object.entries(files)){const n=enc.encode(name),d=enc.encode(txt),sum=crc(d),h=new Uint8Array(30),v=new DataView(h.buffer);v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint32(14,sum,true);v.setUint32(18,d.length,true);v.setUint32(22,d.length,true);v.setUint16(26,n.length,true);chunks.push(h,n,d);const c=new Uint8Array(46),w=new DataView(c.buffer);w.setUint32(0,0x02014b50,true);w.setUint16(4,20,true);w.setUint16(6,20,true);w.setUint32(16,sum,true);w.setUint32(20,d.length,true);w.setUint32(24,d.length,true);w.setUint16(28,n.length,true);w.setUint32(42,offset,true);central.push(c,n);offset+=h.length+n.length+d.length;size+=c.length+n.length;}const end=new Uint8Array(22),v=new DataView(end.buffer);v.setUint32(0,0x06054b50,true);v.setUint16(8,Object.keys(files).length,true);v.setUint16(10,Object.keys(files).length,true);v.setUint32(12,size,true);v.setUint32(16,offset,true);return new Blob([...chunks,...central,end],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});}
function xlsx(name,rows){const sheet=rows.map((r,i)=>'<row r="'+(i+1)+'">'+r.map(v=>'<c t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>').join('')+'</row>').join('');download(name+'.xlsx',zip({'[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>','_rels/.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>','xl/workbook.xml':'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="WoC export" sheetId="1" r:id="rId1"/></sheets></workbook>','xl/_rels/workbook.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>','xl/worksheets/sheet1.xml':'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+sheet+'</sheetData></worksheet>'}));}

let pdfEnginePromise;
let pdfBusy=false;

function loadScript(src){
    return new Promise((resolve,reject)=>{
        const script=document.createElement('script');
        script.src=src;
        script.onload=resolve;
        script.onerror=()=>{
            script.remove();
            reject(new Error('PDF library failed to load'));
        };
        document.head.append(script);
    });
}

function loadPdfEngine(){
    if(!pdfEnginePromise){
        pdfEnginePromise=(async()=>{
            await loadScript('/ui/admin-pdfmake.js');
            await loadScript('/ui/admin-pdf-fonts.js');
            if(!window.pdfMake?.createPdf)
                throw new Error('PDF engine unavailable');
            return window.pdfMake;
        })().catch(error=>{
            pdfEnginePromise=null;
            throw error;
        });
    }
    return pdfEnginePromise;
}

async function pdf(name,rows){
    if(pdfBusy||rows.length<2)return;
    pdfBusy=true;

    try{
        await new Promise(resolve=>setTimeout(resolve,50));
        const engine=await loadPdfEngine();

        const documentDefinition={
            pageSize:'A3',
            pageOrientation:'landscape',
            pageMargins:[32,32,32,38],

            info:{
                title:'Winter of Code 9.0 - Participants',
                author:'MSTC'
            },

            content:[
                {
                    text:'MSTC | WINTER OF CODE 9.0',
                    fontSize:11,
                    bold:true,
                    color:'#17634d'
                },
                {
                    text:'Participant Directory',
                    fontSize:24,
                    bold:true,
                    margin:[0,6,0,8]
                },
                {
                    text:(rows.length-1)+' participants | Generated: '+
                        new Date().toLocaleString('en-IN',{
                            timeZone:'Asia/Kolkata'
                        })+' IST',
                    fontSize:10,
                    color:'#555555',
                    margin:[0,0,0,16]
                },
                {
                    table:{
                        headerRows:1,
                        dontBreakRows:true,
                        widths:[
                            104,150,66,64,65,92,
                            80,80,80,80,94
                        ],
                        body:rows.map((row,index)=>
                            row.map(value=>({
                                text:String(value??''),
                                bold:index===0,
                                color:index===0?'#ffffff':'#172821',
                                fillColor:index===0
                                    ?'#123e34'
                                    :index%2===0?'#edf5f1':'#ffffff',
                                fontSize:9,
                                margin:[0,5,0,5]
                            }))
                        )
                    },
                    layout:'lightHorizontalLines'
                }
            ],

            footer:(current,total)=>({
                columns:[
                    {
                        text:'MSTC | Confidential participant directory',
                        fontSize:8,
                        color:'#777777'
                    },
                    {
                        text:'Page '+current+' of '+total,
                        alignment:'right',
                        fontSize:8,
                        color:'#777777'
                    }
                ],
                margin:[32,10,32,0]
            }),

            defaultStyle:{
                font:'Roboto',
                fontSize:9
            }
        };

        await engine.createPdf(documentDefinition)
            .download(name+'.pdf');

    }catch(error){
        console.error('PDF export failed',error);
        throw error;
    }finally{
        pdfBusy=false;
    }
}

window.wocExport={csv,xlsx,pdf};

})();