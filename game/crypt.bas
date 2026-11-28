# Crystal Crypt: EotB-like demo on the Dungeon Boring Engine 0.2 and VDC-BASIC v3 (RUN"BOOT" loads both).
# Step-based: moving, attacking, casting, using and drinking take a turn, then the monsters act. Turning is free.
# Keys: W/S forward/back, A/D sideways, Q/E turn, 1 Bram attacks, 2 Odo casts a spark (range 3, 2 MP),
#       SPACE use (door, lever, stairs, shrine door), P drink a potion, R rest one turn, X quit.
# tools/build.js writes levels.tab (files, VRAM bases, setter calls per level), loaded to bank 0 $C400 (TA).
# Rules for Blitz! (blitzprep.py): no VDC-BASIC instruction directly after THEN/ELSE, no variables Q0-Q9.
# Reserved names to avoid: ST, TI, DS, ER, EL and anything starting with a keyword.
#
# Screen (tools/mkhud.js, README "How it works"): one bitmap+attribute mode, 120 rows. 3D view chunky (bitmap $0F),
# rendered into the off-screen buffer OB and copied to VD in the vertical blank; HUD optically 320 x 240 (bitmap BM).
# Tile indices are the same in every level map: 0 wall, 1 corridor, 2/3 door, 4 stairs down, 5 gate, 6 lever wall
# (the lever is an overlay), 7 locked door (key), 8 shrine door (crystal). Items: 1 key, 2 potion, 3 crystal.
# Monster types (event param): 1 skeleton, 2 slime, 3 spider, 4 wisp, 5 demon (sprite set = type - 1).
# lines start at 4: blitzc --vdcsys puts its init line (BLOAD"VDCSYS":SYS4864) between the REM line 0 and line 4.
# VB (VCL address of the VIEW list buffer) is the first variable; its value comes from levels.tab.
4 poke 57,0:poke 58,64:clr:vb=0:trap 9000
5 if peek(dec("1c03"))<>dec("30") then print"needs vdc-basic v3 (run boot)":end
6 fs=1:rem 1 = 2 mhz during view and vcl
10 print"crystal crypt ...":bank 0
20 bload"dbe0.2.stub",b0,u8:bload"dbe0.2.lib",b1,u8:if ds<>0 then 9100
30 sys 3328:rreg a,x,y:if a<>0 or x<>3 then 9100
# bitmap mode with attributes, 120 rows of 2 raster lines (register 6 = 120, vertical sync 133), VRAM cleared first
100 rgo 28,24
110 vmf 0,0,65535:vmw 65535,0
# display start 46335 ($B4FF, bitmap) and attributes 0 via RGW: DISP/ATTR of VDC-BASIC do not take effect in Z64K
120 rgw 12,180:rgw 13,255:rgw 20,0:rgw 21,0
130 rgw 0,127:rgw 4,159:rgw 6,120:rgw 7,133:rgw 9,1
140 rgo 25,128
150 rgw 36,0:rgw dec("1a"),dec("ff")
# fixed part: level table, HUD picture, font + icon stash, geometry, buffer, pool, items
200 bload"levels.tab",b0,u8:if ds<>0 then 9100
205 ta=50176:nl=peek(ta):fb=peek(ta+1)+256*peek(ta+2):hr=peek(ta+3):sa=fb+1024:vb=peek(ta+5)+256*peek(ta+6):bm=46335
206 ob=peek(ta+7)+256*peek(ta+8):vw=peek(ta+9):vh=peek(ta+10):vd=peek(ta+11)+256*peek(ta+12):oh=int(ob/256):ol=ob-256*oh
210 bload"huda.vrl",b0,u8:rxv 36869,0:bload"hudb.vrl",b0,u8:rxv 36869,bm
220 bload"font.vrl",b0,u8:rxv 36869,fb
230 bload"view.dvg",b1,u8:if ds<>0 then 9100
240 vcs fb,2,8
260 n=peek(ta+4):tp=ta+13+2*nl:for i=1 to n:gosub 7200:gosub 9500:if a<>0 then 9100
270 next
# tables: directions, monster types (name, hp, damage low, damage span)
300 dim dx(3),dy(3),mt(7),mc(7),mh(7),ma(7),tn$(5),th(5),tl(5),tr(5),hp(1),hm(1),nm$(1),hf(1)
305 dim oc(3),od(3),os(3,3),ot(3,3),ow(3,3),oe(3,3)
310 restore 330:for i=0 to 3:read dx(i),dy(i):next
320 for i=1 to 5:read tn$(i),th(i),tl(i),tr(i):next
330 data 0,-1, 1,0, 0,1, -1,0
340 data "skeleton",8,1,3, "slime",5,1,2, "spider",7,2,2, "wisp",4,2,3, "demon",24,3,4
# party
400 nm$(0)="bram":nm$(1)="odo":hm(0)=30:hm(1)=16:hp(0)=30:hp(1)=16:mm=12:mp=12
410 ky=0:cr=0:po=1:tc=0:lv=1:poke 3066,0
420 for k=0 to 1:vmp bm+(62+76*k)*80+60,nm$(k):next
430 gosub 5000:gosub 5100:gosub 5200
500 gosub 7000
510 t$="the crypt is cold.":gosub 6000
520 gosub 3000
# main loop: one key, maybe one turn ($0BFF = 1 marks the prompt for tools/vice_play.js, 2 the end prompt)
2000 poke 208,0:poke 3071,1:getkey k$
2010 ac=-1:if k$="w" then ac=0
2020 if k$="s" then ac=1
2030 if k$="a" then ac=2
2040 if k$="d" then ac=3
2050 if k$="q" then ac=4
2060 if k$="e" then ac=5
2070 if ac>=0 then 2200
2080 if k$="1" then gosub 4000:goto 2500
2090 if k$="2" then gosub 4100:goto 2500
2100 if k$=" " then gosub 4300:goto 2500
2110 if k$="p" then gosub 4500:goto 2500
2120 if k$="r" then tu=1:goto 2500
2130 if k$="x" then 8990
2140 goto 2000
# movement through MOVE (turning is free, a blocked step costs nothing)
2200 sys 3331,3,ac,0:rreg a,x,y
2210 pc=peek(3072)+256*peek(3073)
2220 if ac=4 then dr=(dr+3) and 3:goto 2400
2230 if ac=5 then dr=(dr+1) and 3:goto 2400
2240 if x=0 then tu=1:ev=peek(3076)+256*peek(3077):gosub 4600:gosub 4950:goto 2500
2250 if x=2 then t$="something blocks.":gosub 6000:goto 2400
2260 if ac<>0 then 2400
2270 gosub 4200:if ct=4 then gosub 4400
2400 gosub 3000:goto 2000
# a turn passed: monsters act, regeneration, picture
2500 if tu=0 then 2000
2510 tu=0:tc=tc+1:for j=0 to 1:if hf(j) then gosub 5350
2515 next:gosub 3500
2520 if tc-5*int(tc/5)=0 and mp<mm and hp(1)>0 then mp=mp+1:gosub 5100
2530 if hp(0)<=0 and hp(1)<=0 then 8000
2540 if wn then 8500
2550 gosub 3000:goto 2000
# picture: object list, VIEW (into the off-screen buffer OB if there is one), VCL, copy, compass; state probe $0BF0-$0BF7 for tools/vice_play.js --bot
# (party cell lo/hi, direction, level, HP Bram, HP Odo, MP, potions); $0BF8/9 DS/A at a load error,
# $0BFA result (1 victory, 2 defeat)
3000 n=0:for i=0 to 7:if mh(i)<=0 then 3020
3010 b=3153+6*n:t=mc(i):hh=int(t/256):poke b,t-256*hh:poke b+1,hh:poke b+2,mt(i)-1:poke b+3,255:poke b+4,ma(i):poke b+5,4:n=n+1
3020 next:poke 3152,n
3030 if fs then fast
3040 poke 3072,ol:poke 3073,oh:sys 3331,4,0,0:rreg a,x,y
3050 vcl vb
3055 if ob then gosub 3200
3060 if fs then slow
3070 vmp bm+13180,mid$("nesw",dr+1,1)
3080 for i=0 to 7:if mh(i)>0 then ma(i)=tc and 1
3090 next
3095 hh=int(pc/256):poke 3056,pc-256*hh:poke 3057,hh:poke 3058,dr:poke 3059,lv:poke 3060,hp(0):poke 3061,hp(1):poke 3062,mp:poke 3063,po:return
# off-screen view buffer -> screen in one block copy, started at the beginning of the vertical blank;
# before that the overlays (wall decals such as the lever) are copied into the buffer
3200 if no then gosub 3300
3210 bank 15:wait 54784,32,32:wait 54784,32:bank 0:vmc ob,vd,vw,vh,80:return
# overlay i is drawn when its face is seen straight ahead at depth 1-3 and no wall or monster is in between
3300 for i=0 to no-1:if od(i)<>dr then 3340
3310 c=pc:for d=1 to 3:c=c+dx(dr)+w*dy(dr):if c=oc(i) then gosub 3350:d=3:goto 3330
3315 for j=0 to 7:if mh(j)>0 and mc(j)=c then d=3
3320 next:p0=c:gosub 9600:if fl and 1 then d=3
3330 next
3340 next:return
3350 if ow(i,d) then gosub 3360
3355 return
3360 vmc os(i,d),ob+ot(i,d),ow(i,d),oe(i,d),vw:return
# monsters: adjacent -> attack, within 5 -> step towards the party
3500 px=pc-w*int(pc/w):py=int(pc/w)
3510 for i=0 to 7:if mh(i)<=0 then 3590
3520 mx=mc(i)-w*int(mc(i)/w):my=int(mc(i)/w):ex=px-mx:ey=py-my:d=abs(ex)+abs(ey)
3530 if d=1 then gosub 3600:goto 3590
3540 if d>5 then 3590
3550 sx=sgn(ex):sy=0:if abs(ey)>abs(ex) then sx=0:sy=sgn(ey)
3560 c=mc(i)+sx+w*sy:gosub 3700:if ok then mc(i)=c:goto 3590
3570 if sx<>0 then sx=0:sy=sgn(ey):goto 3580
3575 sy=0:sx=sgn(ex)
3580 if sx<>0 or sy<>0 then c=mc(i)+sx+w*sy:gosub 3700:if ok then mc(i)=c
3590 next:return
# monster i attacks: Bram in front takes 70 %
3600 k=0:if hp(0)<=0 or (rnd(1)>0.7 and hp(1)>0) then k=1
3610 dm=tl(mt(i))+int(rnd(1)*(tr(mt(i))+1)):ma(i)=2
3620 hp(k)=hp(k)-dm:if hp(k)<0 then hp(k)=0
3625 gosub 5300
3630 t$=tn$(mt(i))+" hits "+nm$(k)+str$(dm):gosub 6000
3640 gosub 5000:if hp(k)=0 then t$=nm$(k)+" falls!":gosub 6000
3650 return
# can a monster enter cell c? (not solid, no other monster, not the party)
3700 ok=0:if c=pc then return
3710 for j=0 to 7:if mh(j)>0 and mc(j)=c then return
3720 next:p0=c:gosub 9600:if (fl and 1)=0 then ok=1
3730 return
# Bram attacks the cell in front
4000 if hp(0)<=0 then t$="bram is dead.":goto 6000
4010 tu=1:gosub 4200:gosub 4800
4020 if mi<0 then t$="bram swings.":goto 6000
4030 dm=2+int(rnd(1)*5):goto 4900
# Odo casts a spark along the view, range 3
4100 if hp(1)<=0 then t$="odo is dead.":goto 6000
4110 if mp<2 then t$="odo needs rest.":goto 6000
4120 tu=1:mp=mp-2:gosub 5100:c=pc
4130 for r=1 to 3:c=c+dx(dr)+w*dy(dr):fc=c:gosub 4800:if mi>=0 then r=3:goto 4150
4140 p0=c:gosub 9600:if fl and 1 then r=3
4150 next:if mi<0 then t$="the spark fizzles.":goto 6000
4160 dm=3+int(rnd(1)*5):goto 4900
# front cell fc, its tile ct and item fi
4200 fc=pc+dx(dr)+w*dy(dr):p0=fc:gosub 9600:ct=x:fi=y and 63:return
# use: door, locked door, lever, stairs, shrine door
4300 gosub 4200
4310 if ct=2 or ct=3 then x=1:gosub 9700:t$="the door opens.":tu=1:goto 6000
4320 if ct=7 and ky=0 then t$="it is locked.":goto 6000
4330 if ct=7 then ky=ky-1:gosub 5200:x=1:gosub 9700:t$="the key turns.":tu=1:goto 6000
4340 if ct=6 then gosub 4700:tu=1:return
4350 if ct=8 and cr=0 then t$="a crystal socket.":goto 6000
4360 if ct=8 then x=1:gosub 9700:t$="the shrine opens!":tu=1:goto 6000
4370 if ct=4 then 4400
4380 t$="nothing happens.":goto 6000
# stairs down: next level
4400 if lv>=nl then t$="no way down yet.":goto 6000
4410 lv=lv+1:gosub 7000:t$="you descend...":goto 6000
# potion: heals the weaker one
4500 if po=0 then t$="no potions.":goto 6000
4510 k=0:if hp(1)>0 and (hp(1)/hm(1)<hp(0)/hm(0) or hp(0)<=0) then k=1
4520 if hp(k)<=0 then t$="too late.":goto 6000
4530 po=po-1:hp(k)=hp(k)+12:if hp(k)>hm(k) then hp(k)=hm(k)
4540 t$=nm$(k)+" drinks.":gosub 6000:gosub 5000:gosub 5200:tu=1:return
# pick up the item in the party's cell
4600 p0=pc:gosub 9600:it=y and 63:if it=0 then return
4610 p0=pc:x=y and 192:gosub 9800
4620 if it=1 then ky=ky+1:t$="found a key."
4630 if it=2 then po=po+1:t$="found a potion."
4640 if it=3 then cr=1:t$="the blue crystal!"
4650 gosub 6000:goto 5200
# lever: every gate of the level (tile 5 in the DMP tile layer) opens
4700 t$="click.":gosub 6000:n=0
4710 for c=0 to w*h-1:bank 1:g=peek(16408+c):bank 0:if g=5 then fc=c:x=1:gosub 9700:n=n+1
4720 next:if n then t$="a gate grinds up.":goto 6000
4730 return
# monster in cell fc -> mi (-1 = none)
4800 mi=-1:for j=0 to 7:if mh(j)>0 and mc(j)=fc then mi=j
4810 next:return
# monster mi takes dm; the picture is drawn at once (hurt phase 3, or the monster gone)
4900 mh(mi)=mh(mi)-dm:ma(mi)=3
4910 t$=tn$(mt(mi))+" takes"+str$(dm):gosub 6000
4920 if mh(mi)>0 then gosub 3000:return
4930 t$=tn$(mt(mi))+" is slain.":gosub 6000:if mt(mi)=5 then wn=1
4940 mh(mi)=0:gosub 3000:return
# teleport: event ev of the new position (DMP event table in bank 1) with type 2 -> other cell of the same group
4950 if ev=65535 then return
4960 bank 1:eo=16384+peek(16402)+256*peek(16403):ne=peek(16390)+256*peek(16391):a=eo+4*ev
4970 if peek(a+2)<>2 then bank 0:return
4980 g=peek(a+3):c=pc:for i=0 to ne-1:a=eo+4*i:if peek(a+2)=2 and peek(a+3)=g and peek(a)+256*peek(a+1)<>pc then c=peek(a)+256*peek(a+1)
4990 next:bank 0:if c=pc then return
4995 p0=c:f=2:x=dr:y=0:p1=0:p2=0:gosub 9500:pc=c:t$="the world spins!":goto 6000
# HUD (tools/mkhud.js, logical 320 x 240): bitmap byte = bm + y * 80 + x / 4, attribute = (y / 2) * 80 + x / 4.
# HP bars 48 lines (filled from the bottom, bitmap $FF = ink), dead portrait: bitmap cleared, attributes grey, "dead".
# VMF/VMC with reps 0 means 256: never pass 0.
5000 for j=0 to 1:f=int(48*hp(j)/hm(j)):a=bm+(8+76*j)*80+73
5010 if f<48 then gosub 5040
5015 if f>0 then gosub 5050
5020 if hp(j)<=0 then gosub 5060
5030 next:return
5040 vmf a,0,2,48-f,80:return
5050 vmf a+(48-f)*80,255,2,f,80:return
5060 vmf bm+(8+76*j)*80+60,0,12,48,80:vmf (4+38*j)*80+60,14,12,24,80:vmp bm+(28+76*j)*80+62,"dead":return
5100 f=int(48*mp/mm):a=bm+84*80+76:if f<48 then gosub 5140
5105 if f>0 then gosub 5150
5110 return
5140 vmf a,0,2,48-f,80:return
5150 vmf a+(48-f)*80,255,2,f,80:return
# hit feedback: the name row of the card turns red with the damage for one turn (attributes ink 9), then back
5300 vmf (31+38*k)*80+59,9,20,4,80:vmp bm+(62+76*k)*80+60,left$(nm$(k)+" -"+mid$(str$(dm),2)+"     ",10):hf(k)=1:return
5350 vmf (31+38*j)*80+59,15,20,4,80:vmp bm+(62+76*j)*80+60,left$(nm$(j)+"          ",10):hf(j)=0:return
# inventory icons 24 x 24 (stash: bitmap 6 x 24, attributes 6 x 12) and potion count
5200 a=60:if ky then gosub 5250
5210 if ky=0 then gosub 5260
5220 a=67:if cr then gosub 5270
5230 a=74:vmc sa+432,bm+14400+a,6,24,80:vmc sa+576,7200+a,6,12,80:vmp bm+16715,mid$(str$(po),2,1)
5240 return
5250 vmc sa,bm+14400+a,6,24,80:vmc sa+144,7200+a,6,12,80:return
5260 vmf bm+14400+a,0,6,24,80:return
5270 vmc sa+216,bm+14400+a,6,24,80:vmc sa+360,7200+a,6,12,80:return
# log (9 lines of 8 raster lines): scroll the bitmap 8 lines up, print t$ in the last line (27 characters)
6000 vmc bm+13762,bm+13122,54,64,80,80
6010 vmf bm+18242,0,54,8,80
6020 vmp bm+18242,left$(t$,27):return
# load level lv (block in levels.tab): files to bank 1, VRL chunks into VRAM, setter calls, monsters from the DMP
7000 tp=ta+peek(ta+11+2*lv)+256*peek(ta+12+2*lv):nb=peek(tp):nv=peek(tp+1):nc=peek(tp+2):tp=tp+3
7020 for i=1 to nb:gosub 7250:bload(f$),b1,u8:next
7030 for i=1 to nv:gosub 7250:v=peek(tp)+256*peek(tp+1):tp=tp+2:bload(f$),b0,u8:rxv 36869,v:next
7040 if ds<>0 then 9100
7050 for i=1 to nc:gosub 7200:gosub 9500:if a<>0 then 9100
7060 next:w=x:h=y:pc=peek(3072)+256*peek(3073):dr=peek(3074)
7065 no=peek(tp):tp=tp+1:for i=0 to no-1:oc(i)=peek(tp)+256*peek(tp+1):od(i)=peek(tp+2):tp=tp+3:gosub 7180:next
7070 for i=0 to 7:mh(i)=0:next:n=0:bank 1
7080 ne=peek(16390)+256*peek(16391):eo=16384+peek(16402)+256*peek(16403)
7090 for i=0 to ne-1:a=eo+4*i:if peek(a+2)=1 and n<8 then gosub 7150
7100 next:bank 0:return
7150 mc(n)=peek(a)+256*peek(a+1):mt(n)=peek(a+3):mh(n)=th(mt(n)):ma(n)=0:n=n+1:return
# overlay i, depth 1-3: VRAM source, buffer offset, width, height
7180 for d=1 to 3:os(i,d)=peek(tp)+256*peek(tp+1):ot(i,d)=peek(tp+2)+256*peek(tp+3):ow(i,d)=peek(tp+4):oe(i,d)=peek(tp+5):tp=tp+6:next:return
# one setter call (9 bytes at tp) -> f, x, y, p0, p1, p2
7200 f=peek(tp):x=peek(tp+1):y=peek(tp+2):p0=peek(tp+3)+256*peek(tp+4):p1=peek(tp+5)+256*peek(tp+6)
7210 p2=peek(tp+7)+256*peek(tp+8):tp=tp+9:return
# one file name (length + characters at tp) -> f$
7250 n=peek(tp):f$="":for j=1 to n:f$=f$+chr$(peek(tp+j)):next:tp=tp+n+1:return
# end
8000 t$="the party falls.":gosub 6000:poke 3066,2:goto 8900
8500 t$="the crypt is free.":gosub 6000:t$="victory!":gosub 6000:poke 3066,1
8900 poke 208,0:poke 3071,2:getkey k$
8990 slow:graphic 0:end
9000 trap:slow:graphic 0:print"?error";er;"in line";el:end
9100 poke 3064,ds:poke 3065,a:trap:slow:graphic 0:print"load or setup error, ds=";ds;" a=";a:end
# engine call F, X, Y with P0-P2 in the parameter block
9500 poke 3072,p0-256*int(p0/256):poke 3073,int(p0/256):poke 3074,p1-256*int(p1/256):poke 3075,int(p1/256)
9505 poke 3076,p2-256*int(p2/256):poke 3077,int(p2/256)
9510 sys 3331,f,x,y:rreg a,x,y:return
# CELL p0 -> x tile, y content, fl flags
9600 poke 3072,p0-256*int(p0/256):poke 3073,int(p0/256):sys 3331,5,0,0:rreg a,x,y:fl=peek(3074):return
# SETCELL fc, x
9700 poke 3072,fc-256*int(fc/256):poke 3073,int(fc/256):sys 3331,6,x,0:return
# SETITEM p0, x
9800 poke 3072,p0-256*int(p0/256):poke 3073,int(p0/256):sys 3331,16,x,0:return
