// Also handles v3 editors without native compact mode.
export function compactPage(page,query) {
  if (!page?.controls || query?.detail==="full") return page;
  return {...page, controls:page.controls.map(({hint,...c})=>{
    for (const [key,count] of [["value","valueCount"],["options","optionCount"]]) {
      const v=c[key];
      if (Array.isArray(v) && (v.length>8 || JSON.stringify(v).length>160) || typeof v==="string" && v.length>160) {
        delete c[key];
        c[count]=v.length;
        c.requiresFull=true;
      }
    }
    return c;
  })};
}
