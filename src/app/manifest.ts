import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {name:"The Warden’s Journal",short_name:"Warden’s Journal",description:"A private illustrated field journal",
    start_url:"/",scope:"/",display:"standalone",background_color:"#faf3e7",theme_color:"#14232c",
    icons:[{src:"/icons/journal-192.png",sizes:"192x192",type:"image/png"},
      {src:"/icons/journal-512.png",sizes:"512x512",type:"image/png",purpose:"any"}]};
}
