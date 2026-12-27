import numpy as np
from PIL import Image
from scipy import ndimage as nd
O='/home/user/Mytraining-/public/textures/';import os;os.makedirs(O,exist_ok=True)
rng=np.random.default_rng(7);N=1024
fy=np.fft.fftfreq(N)[:,None]*N;fx=np.fft.fftfreq(N)[None,:]*N
def noise(beta=1.0,lo=1,hi=512,ax=1,ay=1):
    f=np.hypot(fx*ax,fy*ay);f[0,0]=1
    a=np.where((f>=lo)&(f<=hi),f**-beta,0);z=np.fft.ifft2(np.fft.fft2(rng.standard_normal((N,N)))*a).real
    z-=z.mean();return z/z.std()
sm=lambda x,a,b:np.clip((x-a)/(b-a),0,1)**2*(3-2*np.clip((x-a)/(b-a),0,1))
def save(n,a,q=84):Image.fromarray(np.clip(a*255,0,255).astype('uint8')).save(O+n+'.webp',quality=q)
def normal(h,s):
    dx=(np.roll(h,-1,1)-np.roll(h,1,1))*s;dy=(np.roll(h,-1,0)-np.roll(h,1,0))*s
    n=np.stack([-dx,dy,np.ones_like(h)],-1);n/=np.linalg.norm(n,axis=-1,keepdims=True);return n*.5+.5
def col(t,stops):
    xs=[s[0] for s in stops];return np.stack([np.interp(t,xs,[s[1][i]/255 for s in stops]) for i in range(3)],-1)
# asphalt: aggregate grains + wear + hairline cracks
g=noise(0,60,400);agg=sm(noise(.2,90,260),.9,2.0);wear=noise(1.6,1,20);cr=np.abs(noise(1.7,2,120));crack=1-sm(cr,0,.012);crack*=sm(noise(1.5,1,8),.6,1.2)
v=.30+.028*g+.05*wear*.5+.12*agg-.13*crack
save('asphalt',np.stack([v*1.0,v*.985,v*.96],-1));h=.5*nd.gaussian_filter(g,1,mode='wrap')+agg-1.5*crack;save('asphalt_n',normal(h,.55))
# limestone / granite rock: ridged strata and fissures
b=noise(1.9,1,500);st=noise(1.6,2,300,ax=1.5,ay=.7);r=1-np.abs(noise(1.8,2,400));r2=1-np.abs(noise(1.5,5,500))
h=1.3*b+.55*st+1.2*r+.7*r2+.12*noise(.6,40,500);h=(h-h.mean())/h.std()
t=np.clip(.5+.2*h+.04*noise(.3,60,500),0,1);cav=np.clip((h-nd.gaussian_filter(h,14,mode='wrap'))*.35+.8,.35,1.15)
c=col(t,[(0,(92,84,76)),(.45,(150,140,126)),(.75,(186,176,160)),(1,(214,206,192))])*cav[...,None];lich=sm(noise(1.4,3,90),1.1,1.9)[...,None];c=c*(1-lich*.35)+lich*.35*np.array([.55,.52,.36])
save('rock',c);save('rock_n',normal(h,2.2))
# sand / gravel
g=noise(.4,20,480);u=noise(1.7,1,30);c=col(np.clip(.5+.09*g+.1*u,0,1),[(0,(150,126,96)),(.5,(204,182,146)),(1,(238,222,194))]);save('sand',c)
# water normals: directional spectrum so waves have a grain
h=noise(1.55,3,220,ax=.8,ay=1.35)+.4*noise(1.2,20,256);save('water_n',normal(h,1.15),90)
# concrete floor (studio)
c=.42+.03*noise(1.6,1,60)+.012*noise(0,80,500);save('concrete',np.stack([c,c*.99,c*.97],-1))
# noise lookup rgba for shaders
n=np.stack([noise(1.6,1,128),noise(1.9,2,128),noise(1.2,4,256)],-1);save('noise',.5+.17*n,92)
# grass, dirt, dirt normal
E_='node_modules/@dgreenheck/ez-tree/src/app/public/'
for a,b_ in(('grass.jpg','grass'),('dirt_color.jpg','dirt'),('dirt_normal.jpg','dirt_n')):Image.open(E_+a).convert('RGB').save(O+b_+'.webp',quality=84)
# impostor atlas: bleed colour under transparent pixels to avoid dark halos
a=np.asarray(Image.open('rawt/atlas.png').convert('RGBA'));al=a[...,3]>40
i=nd.distance_transform_edt(~al,return_distances=False,return_indices=True);o=a.copy();o[...,:3]=a[...,:3][tuple(i)]
Image.fromarray(o).save(O+'trees_atlas.webp',quality=88,exact=True)
W=Image.new('RGB',(1500,600))
for k,n in enumerate(['asphalt','asphalt_n','rock','rock_n','sand','water_n','concrete','noise','grass','dirt']):W.paste(Image.open(O+n+'.webp').convert('RGB').resize((300,300)),(k%5*300,k//5*300))
W.save('tex2.png')
