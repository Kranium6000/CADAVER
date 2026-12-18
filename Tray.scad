// CADAVER demo • choose a part or export the whole assembly
/* [Dimensions] */
width = 120; // [60:1:250]
depth = 78; // [45:1:250]
height = 30; // [12:1:110]
wall = 2.4; // [1:0.1:5]
radius = 10; // [6:1:18]
/* [Details] */
divider = true;
label = "CADAVER";
/* [Hidden] */
part = "All"; // cadaver-parts: Tray, Lid
draft = false; // cadaver-draft
draft_segments = 16; // cadaver-adaptive
$fn = draft ? draft_segments : 80;
module rounded(w,d,h,r){
 linear_extrude(h) offset(r=r) square([w-2*r,d-2*r],center=true);
}
if(part=="All" || part=="Tray"){
 difference(){
 rounded(width,depth,height,radius);
 translate([0,0,wall]) rounded(width-2*wall,depth-2*wall,height,radius-wall);
 }
 if(divider) translate([0,0,height/2]) cube([wall,depth-1,height-4],center=true);
 if(label!="") translate([0,-depth/2+.1,height/2]) rotate([90,0,0])
 linear_extrude(.8) text(label,size=min(height*.35,(width-2*radius)/max(1,len(label))),halign="center",valign="center",font="Liberation Sans:style=Bold");
}
if(part=="Lid" || part=="All") translate([0,part=="All"?depth+8:0,0]){
 rounded(width,depth,wall,radius);
 translate([0,0,wall-.1]) rounded(width-2*wall-.6,depth-2*wall-.6,1.5,radius-wall-.3);
}
