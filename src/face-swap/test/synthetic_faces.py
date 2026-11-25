"""Original procedural illustrated portraits. No photos, external assets or real people."""
import cv2 as cv
import numpy as np


def portrait(identity=0, mouth=0, yaw=0, occlusion=False):
    h=w=640
    yy,xx=np.mgrid[:h,:w]
    image=np.zeros((h,w,3),np.uint8); image[:]=[198,209,219]
    cv.ellipse(image,(320,665),(245,140),0,0,360,(80,72,62) if identity==0 else (92,62,102),-1,cv.LINE_AA)
    cv.rectangle(image,(275,440),(365,565),(135,171,202),-1)
    for x in [161,479]:
        cv.ellipse(image,(x,310),(23,48),0,0,360,(132,174,207),-1,cv.LINE_AA)
    dx=(xx-320)/158;dy=(yy-300)/207
    mask=dx*dx+dy*dy<1
    light=np.clip(.88+.16*(-dx)-.12*dy-.13*dx*dx, .5,1.2)
    color=np.array([137,183,219] if identity==0 else [112,161,201])
    texture=np.random.default_rng(identity+44).normal(0,1.0,(h,w,1))
    skin=np.clip(color[None,None,:]*light[...,None]+texture,0,255).astype(np.uint8)
    image[mask]=skin[mask]
    hair=(35,44,53) if identity==0 else (33,29,25)
    cv.ellipse(image,(320,158),(153,78),0,180,360,hair,-1,cv.LINE_AA)
    cv.ellipse(image,(228,176),(68,82),20,180,330,hair,-1,cv.LINE_AA)
    cv.ellipse(image,(410,174),(68,80),-20,210,360,hair,-1,cv.LINE_AA)
    for side,base in [(-1,263),(1,377)]:
        eye_x=int(base+yaw*.35)
        radius=int(35*(1-abs(yaw)/160 if side*np.sign(yaw)>0 else 1))
        cv.ellipse(image,(eye_x,259),(radius,13),-side*3,0,360,(226,231,233),-1,cv.LINE_AA)
        cv.ellipse(image,(eye_x,257),(radius,14),-side*3,185,355,(58,72,86),2,cv.LINE_AA)
        cv.circle(image,(eye_x+int(yaw*.05),259),10,(77,100,93) if identity==0 else (64,71,89),-1,cv.LINE_AA)
        cv.circle(image,(eye_x,259),5,(20,25,28),-1,cv.LINE_AA)
        cv.circle(image,(eye_x-3,255),2,(242,244,245),-1,cv.LINE_AA)
        cv.ellipse(image,(eye_x,232),(radius+5,8),side*5,188,355,hair,7,cv.LINE_AA)
    nose=320+int(yaw*.6)
    cv.line(image,(nose-7,278),(nose-14,330),(127,166,199),3,cv.LINE_AA)
    cv.ellipse(image,(nose,331),(23,12),0,0,180,(111,144,173),3,cv.LINE_AA)
    cv.ellipse(image,(nose,320),(11,13),0,0,360,(166,203,230),-1,cv.LINE_AA)
    for x in [nose-15,nose+15]:cv.ellipse(image,(x,334),(5,3),0,0,360,(58,84,108),-1,cv.LINE_AA)
    lip_x=320+int(yaw*.35)
    cv.ellipse(image,(lip_x,383),(57,12+mouth),0,0,360,(74,89,145),-1,cv.LINE_AA)
    cv.ellipse(image,(lip_x,384),(47,3+mouth),0,0,360,(30,36,60),-1,cv.LINE_AA)
    if mouth:cv.ellipse(image,(lip_x,377),(39,max(3,mouth//3)),0,0,180,(227,231,228),-1,cv.LINE_AA)
    cv.ellipse(image,(320,426),(45,11),0,10,170,(143,181,208),2,cv.LINE_AA)
    if identity==1:
        cv.ellipse(image,(320,410),(100,64),0,5,175,(69,87,112),3,cv.LINE_AA)
        for x in range(239,408,7):cv.line(image,(x,428),(x+2,436),(82,107,131),1,cv.LINE_AA)
    if occlusion:
        cv.rectangle(image,(182,348),(253,451),(149,180,211),-1,cv.LINE_AA)
        for x in [188,202,217,232]:cv.ellipse(image,(x,348),(10,44),-10,0,360,(149,180,211),-1,cv.LINE_AA)
    return cv.resize(image,(240,240),interpolation=cv.INTER_AREA)
