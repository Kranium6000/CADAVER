/* [Dimensions] */
slots = 2; // [1:1:10]
height = 12; // [4:1:24]
/* [Hidden] */
$fn=36;
difference(){
  linear_extrude(height) offset(r=6) square([110,66],center=true);
  for(i=[0:slots-1])
    translate([-45+i*10,0,-1]) linear_extrude(height+2)
      hull() for(y=[-25,25]) translate([0,y]) circle(d=6);
}
