"""Builds public/data/areas.json (projected, simplified SVG paths) from the parsed
geoBoundaries ADM1/ADM2 data. Run once: python3 tools/build_map.py raw.json"""
import json, sys, math, re
from shapely.geometry import shape, mapping
from shapely.ops import unary_union

UZ = {
 'Andijan':'Andijon','Ulugnar':"Ulug'nor",'Khadjaabad':"Xo'jaobod",'Markhamat':'Marhamat','Asaka':'Asaka','Shakhrixan':'Shahrixon','Boz':"Bo'z",'Djalalkuduk':'Jalaquduq','Bulakbashi':'Buloqboshi','Kurgantepa':"Qo'rg'ontepa",'Balikchi':'Baliqchi','Khanabad':'Xonobod','Altinkul':"Oltinko'l",'Izboskan':'Izboskan','Paxtaabad':'Paxtaobod',
 'Gijduvan':"G'ijduvon",'Jondor':'Jondor','Alat':'Olot','Kagan':'Kogon','Shafirkan':'Shofirkon','Ramitan':'Romitan','Peshku':'Peshku','Vabkent':'Vobkent','Bukhara':'Buxoro','Karakul':"Qorako'l",'Karaulbazar':'Qorovulbozor',
 'Kokand':"Qo'qon",'Furkat':'Furqat','Uzbekistan':"O'zbekiston",'Besharik':'Beshariq','Sokh':"So'x",'Fergana':"Farg'ona",'Kushtepa':"Qo'shtepa",'Buvayda':'Buvayda','Dangara':"Dang'ara",'Yazyavan':'Yozyovon','Kuva':'Quva','Tashlak':'Toshloq','Margilan':"Marg'ilon",'Uchkuprik':"Uchko'prik",'Kuvasay':'Quvasoy','Altiarik':'Oltiariq','Rishtan':'Rishton','Bagdad':"Bag'dod",
 'Farish':'Forish','Mirzachul':"Mirzacho'l",'Arnasay':'Arnasoy','Yangiabad':'Yangiobod','Dzhizak':'Jizzax','Bakhmal':'Baxmal','Gallyaaral':"G'allaorol",'Dustlik':"Do'stlik",'Zafarabad':'Zafarobod','Zaamin':'Zomin','Zarbdar':'Zarbdor','Paxtakor':'Paxtakor','Sharof Rashidov':'Sharof Rashidov',
 'Yangikurgan':"Yangiqo'rg'on",'Kasansay':'Kosonsoy','Namangan':'Namangan','Uychi':'Uychi','Chartak':'Chortoq','Narin':'Norin','Uchkurgan':"Uchqo'rg'on",'Mingbulak':'Mingbuloq','Chust':'Chust','Pap':'Pop','Turakurgan':"To'raqo'rg'on",
 'Karmana':'Karmana','Uchkuduk':'Uchquduq','Kanimekh':'Konimex','Tamdi':'Tomdi','Navbakhor':'Navbahor','Nurata':'Nurota','Navoi':'Navoiy','Kiziltepa':'Qiziltepa','Khatirchi':'Xatirchi','Zarafshan':'Zarafshon',
 'Yakkabag':"Yakkabog'",'Kitab':'Kitob','Kamashi':'Qamashi','Karshi':'Qarshi','Kasbi':'Kasbi','Mirishkar':'Mirishkor','Nishan':'Nishon','Guzar':"G'uzor",'Dehkanabad':'Dehqonobod','Kasan':'Koson','Mubarek':'Muborak','Chirakchi':'Chiroqchi','Shakhrisabz':'Shahrisabz',
 'Amudarya':'Amudaryo','Chimbay':'Chimboy','Kanlikul':"Qanliko'l",'Shumanay':'Shumanay','Khojeyli':"Xo'jayli",'Kegeyli':'Kegeyli','Muynak':"Mo'ynoq",'Nukus':'Nukus','Karauzyak':"Qorao'zak",'Kungrad':"Qo'ng'irot",'Takhtakupir':"Taxtako'pir",'Turtkul':"To'rtko'l",'Beruniy':'Beruniy','Urgench':'Urganch','Ellikkala':"Ellikqal'a",
 'Bulungur':"Bulung'ur",'Pakhtachi':'Paxtachi','Pastdargom':"Pastdarg'om",'Ishtikhan':'Ishtixon','Narpay':'Narpay','Kattakurgan':"Kattaqo'rg'on",'Koshrabad':"Qo'shrabot",'Samarkand':'Samarqand','Urgut':'Urgut','Taylak':'Toyloq','Dzhambay':'Jomboy','Payarik':'Payariq','Akdarya':'Oqdaryo','Nurabad':'Nurobod',
 'Gulistan':'Guliston','Saykhunabad':'Sayxunobod','Akaltin':'Oqoltin','Sirdarya':'Sirdaryo','Bayaut':'Boyovut','Shirin':'Shirin','Yangiyer':'Yangiyer','Sardoba':'Sardoba','Khavas':'Xovos','Mirzaabad':'Mirzaobod',
 'Baysun':'Boysun','Muzrabad':'Muzrabot','Sherabad':'Sherobod','Angor':'Angor','Termez':'Termiz','Sariasiya':'Sariosiyo','Dzharkurgan':"Jarqo'rg'on",'Kizirik':'Qiziriq','Shurchi':"Sho'rchi",'Kumkurgan':"Qumqo'rg'on",'Uzun':'Uzun','Altinsay':'Oltinsoy','Denau':'Denov',
 'Bekabad':'Bekobod','Urtachirchik':"O'rtachirchiq",'Kuyichirchik':'Quyichirchiq','Chinaz':'Chinoz','Akhangaran':'Ohangaron','Buka':"Bo'ka",'Akkurgan':"Oqqo'rg'on",'Pskent':'Piskent','Almalik':'Olmaliq','Bektemir':'Bektemir','Sergeli':'Sergeli','Yangiyul':"Yangiyo'l",'Chilanzar':'Chilonzor','Uchtepa':'Uchtepa','Tashkent':'Toshkent','Yakkasaray':'Yakkasaroy','Almazar':'Olmazor','Shaykhantokhur':'Shayxontohur','Yunusabad':'Yunusobod','Kibray':'Qibray','Yashnobod':'Yashnobod','Mirabad':'Mirobod','Mirzo Ulugbek':"Mirzo Ulug'bek",'Bostanlik':"Bo'stonliq",'Chirchik':'Chirchiq','Nurafshon':'Nurafshon','Yukarichirchik':'Yuqorichirchiq','Parkent':'Parkent','Angren':'Angren','Zangiata':'Zangiota',
 'Bagat':"Bog'ot",'Gurlen':'Gurlan','Koshkupir':"Qo'shko'pir",'Shavat':'Shovot','Khiva':'Xiva','Khazarasp':'Hazorasp','Khanka':'Xonqa','Yangiarik':'Yangiariq','Yangibazar':'Yangibozor',
}
REGION_ID = {'Toshkent sh.':'toshkent-sh','Toshkent viloyati':'toshkent','Namangan viloyati':'namangan',"Farg'ona viloyati":'fargona','Andijon viloyati':'andijon','Sirdaryo viloyati':'sirdaryo','Jizzax viloyati':'jizzax','Navoiy viloyati':'navoiy','Samarqand viloyati':'samarqand','Qashqadaryo viloyati':'qashqadaryo','Surxondaryo viloyati':'surxondaryo','Buxoro viloyati':'buxoro','Xorazm viloyati':'xorazm','Qoraqalpogʻiston Respublikasi':'qoraqalpogiston'}
REGION_NAME = {'toshkent-sh':'Toshkent shahri','toshkent':'Toshkent viloyati','namangan':'Namangan viloyati','fargona':"Farg'ona viloyati",'andijon':'Andijon viloyati','sirdaryo':'Sirdaryo viloyati','jizzax':'Jizzax viloyati','navoiy':'Navoiy viloyati','samarqand':'Samarqand viloyati','qashqadaryo':'Qashqadaryo viloyati','surxondaryo':'Surxondaryo viloyati','buxoro':'Buxoro viloyati','xorazm':'Xorazm viloyati','qoraqalpogiston':"Qoraqalpog'iston Respublikasi"}

def uzfix(s):  # Uzbek Latin apostrophes: oʻ gʻ and ʼ
    s=re.sub(r"([OoGg])'",lambda m:m.group(1)+'\u02bb',s)
    return s.replace("'",'\u02bc')
def slug(s):
    s=s.lower().replace('\u02bb','').replace('\u02bc','').replace("'",'')
    return re.sub(r'[^a-z0-9]+','-',s).strip('-')

raw=json.load(open(sys.argv[1]))
def geom(f):
    g=f['geometry']
    if g['type']=='GeometryCollection': return unary_union([shape(x) for x in g['geometries']])
    return shape(g)

regions={}
for f in raw['regions']['features']:
    rid=REGION_ID[f['properties']['name']]; regions[rid]=geom(f).buffer(0)
country=unary_union(list(regions.values()))
lon0,lat0=64.5,41.4
k=math.cos(math.radians(lat0))
minx,miny,maxx,maxy=country.bounds
W=1000; S=W/((maxx-minx)*k); H=(maxy-miny)*S
def proj(x,y): return ((x-minx)*k*S, (maxy-y)*S)
def to_path(g):
    polys=[g] if g.geom_type=='Polygon' else list(getattr(g,'geoms',[]))
    out=[]
    for p in polys:
        if p.geom_type!='Polygon' or p.area==0: continue
        for ring in [p.exterior,*p.interiors]:
            pts=[proj(x,y) for x,y in ring.coords]
            if len(pts)<4: continue
            out.append('M'+'L'.join(f'{x:.1f},{y:.1f}' for x,y in pts[:-1])+'Z')
    return ''.join(out)
def box(g):
    a,b,c,d=g.bounds; x0,y1=proj(a,b); x1,y0=proj(c,d); return [round(x0,1),round(y0,1),round(x1-x0,1),round(y1-y0,1)]
def centre(g):
    p=g.representative_point(); x,y=proj(p.x,p.y); return [round(x,1),round(y,1)]

TASHKENT_CITY={'Bektemir','Sergeli','Chilanzar','Uchtepa','Yakkasaray','Almazar','Shaykhantokhur','Yunusabad','Yashnobod','Mirabad','Mirzo Ulugbek'}
deg=lambda px: px/(k*S)  # pixels -> degrees (approx)
out={'w':W,'h':round(H,1),'country':to_path(country.simplify(deg(0.6))),'regions':[],'districts':[]}
for rid,g in regions.items():
    out['regions'].append({'id':rid,'name':uzfix(REGION_NAME[rid]),'path':to_path(g.simplify(deg(0.5))),'c':centre(g),'b':box(g)})

found={}
for file,fc in raw.items():
    if file=='regions': continue
    for f in fc['features']:
        n=f['properties']['name'].replace('\u0430','a')
        if n=='Toshkent sh.': continue
        g=geom(f).buffer(0); pt=g.representative_point()
        rid=next((r for r,rg in regions.items() if rg.contains(pt)),None)
        if rid is None: rid=min(regions,key=lambda r:regions[r].distance(pt))
        if n in TASHKENT_CITY: rid='toshkent-sh'
        city=n.endswith(' city'); base=n[:-5] if city else n
        uz=UZ.get(base); 
        if uz is None: print('no uz name for',repr(base)); uz=base
        name=uzfix(uz+(' shahri' if city else ' tumani'))
        key=(rid,name)
        found[key]=unary_union([found[key],g]) if key in found else g
for (rid,name),g in sorted(found.items(),key=lambda x:(x[0][0],x[0][1])):
    out['districts'].append({'id':rid+'--'+slug(name),'r':rid,'name':name,'path':to_path(g.simplify(deg(0.12))),'c':centre(g),'b':box(g)})
json.dump(out,open(sys.argv[2],'w'),ensure_ascii=False,separators=(',',':'))
from collections import Counter
print(len(out['regions']),'regions',len(out['districts']),'districts',Counter(d['r'] for d in out['districts']))
