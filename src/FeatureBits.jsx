import React from 'react';
export function PageIntro({eyebrow,title,desc}){return <div className="page-intro"><p className="eyebrow">{eyebrow}</p><h1>{title}</h1>{desc&&<p>{desc}</p>}</div>}
export function Empty({icon,title,text,children}){return <div className="empty-state"><span>{icon}</span><h3>{title}</h3><p>{text}</p>{children}</div>}
