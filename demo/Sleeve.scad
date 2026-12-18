/* [Dimensions] */
diameter = 92; // [42:1:110]
height = 40; // [10:1:70]
wall = 4; // [2:1:9]
/* [Hidden] */
$fn=96;
difference(){
  union(){
    cylinder(d=diameter,h=height);
    cylinder(d=diameter+10,h=4);
    translate([0,0,height-4]) cylinder(d=diameter+4,h=4);
  }
  translate([0,0,-1]) cylinder(d=diameter-2*wall,h=height+2);
}
