import os, json, time, asyncio, secrets, hashlib
from pathlib import Path
from typing import Optional
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Header, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy import create_engine, Column, Integer, String, Float, Boolean, Text
from sqlalchemy.orm import declarative_base, sessionmaker

BASE_DIR=Path(__file__).resolve().parents[2]
load_dotenv(BASE_DIR/'.env')
ADMIN_PASSWORD=os.getenv('ADMIN_PASSWORD','change-this-password')
DATABASE_URL=os.getenv('DATABASE_URL','sqlite:///./nxtgen_live.db')
if DATABASE_URL.startswith('sqlite'): engine=create_engine(DATABASE_URL,connect_args={'check_same_thread':False})
else: engine=create_engine(DATABASE_URL,pool_pre_ping=True)
Session=sessionmaker(bind=engine,expire_on_commit=False); Base=declarative_base()
class Student(Base):
    __tablename__='students'; id=Column(Integer,primary_key=True); name=Column(String(120),unique=True,index=True); class_name=Column(String(40),default=''); roll=Column(String(40),default=''); joined_at=Column(Float,default=time.time)
class Answer(Base):
    __tablename__='answers'; id=Column(Integer,primary_key=True); student_name=Column(String(120),index=True); question_id=Column(String(40)); chosen=Column(Integer); correct=Column(Boolean); elapsed=Column(Float); points=Column(Integer,default=0); created_at=Column(Float,default=time.time)
Base.metadata.create_all(engine)

app=FastAPI(title='NXTGEN Classroom Live MCQ API',version='1.0.0')
origins=[x.strip() for x in os.getenv('CORS_ORIGINS','http://localhost:5173,http://127.0.0.1:5173').split(',') if x.strip()]
app.add_middleware(CORSMiddleware,allow_origins=origins,allow_origin_regex=r'https?://(localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d+)?',allow_credentials=True,allow_methods=['*'],allow_headers=['*'])
BANK_PATH=BASE_DIR/'question_bank'/'python_questions.json'
try: QUESTION_BANK=json.loads(BANK_PATH.read_text(encoding='utf8'))
except Exception: QUESTION_BANK=[]
state={'live':False,'subject':'Python','question_id':None,'question_index':0,'timer_seconds':45,'timer_started_at':None,'time_remaining':None,'revealed':False,'points_per_correct':10,'session_id':secrets.token_hex(6),'presentation':False}
ws_clients=set(); admin_tokens=set(); started_at_by_student={}
class Login(BaseModel): password:str
class Join(BaseModel): name:str=Field(min_length=2,max_length=120); class_name:str=''; roll:str=''
class LiveConfig(BaseModel): subject:str='Python'; timer_seconds:int=45; points_per_correct:int=10
class QuestionSelect(BaseModel): question_id:str
class AnswerIn(BaseModel): question_id:str; chosen:int=Field(ge=0,le=3); elapsed:float=Field(ge=0)
class Presentation(BaseModel): enabled:bool
async def broadcast():
    payload=json.dumps(await public_state())
    stale=[]
    for ws in list(ws_clients):
        try: await ws.send_text(payload)
        except Exception: stale.append(ws)
    for ws in stale: ws_clients.discard(ws)
async def public_state():
    now=time.time(); remain=None
    if state['timer_started_at']:
        remain=max(0,state['timer_seconds']-(now-state['timer_started_at']))
    q=next((q for q in QUESTION_BANK if q['id']==state['question_id']),None)
    db=Session(); students=db.query(Student).count(); answers=db.query(Answer).all(); db.close()
    leaderboard=make_leaderboard(answers)
    return {'live':state['live'],'subject':state['subject'],'question_id':state['question_id'],'question_index':state['question_index'],'timer_seconds':state['timer_seconds'],'timer_started_at':state['timer_started_at'],'time_remaining':remain,'revealed':state['revealed'],'points_per_correct':state['points_per_correct'],'presentation':state['presentation'],'student_count':students,'leaderboard':leaderboard,'question':safe_question(q) if q else None}
def safe_question(q):
    if not q:return None
    return {k:v for k,v in q.items() if k not in ('correct','explanation')}
def make_leaderboard(answers):
    d={}
    for a in answers:
        r=d.setdefault(a.student_name,{'name':a.student_name,'score':0,'correct':0,'wrong':0,'answers':0,'speed_total':0})
        r['answers']+=1;r['speed_total']+=a.elapsed
        if a.correct:r['correct']+=1;r['score']+=a.points
        else:r['wrong']+=1
    rows=list(d.values())
    for r in rows:r['accuracy']=round(100*r['correct']/r['answers']) if r['answers'] else 0;r['avg_speed']=round(r['speed_total']/r['answers'],1);r.pop('speed_total')
    return sorted(rows,key=lambda r:(-r['score'],-r['correct'],r['avg_speed']))
def require_admin(token):
    if not token or token not in admin_tokens: raise HTTPException(401,'Admin authentication required')
@app.get('/api/health')
def health():return {'status':'ok','database':'connected','question_count':len(QUESTION_BANK)}
@app.post('/api/admin/login')
def login(data:Login):
    if not secrets.compare_digest(data.password,ADMIN_PASSWORD):raise HTTPException(401,'Incorrect admin password')
    token=secrets.token_urlsafe(32);admin_tokens.add(token);return {'token':token}
@app.get('/api/questions')
def questions(subject:Optional[str]=None,admin:bool=False,x_admin_token:str=Header(default='')):
    if admin: require_admin(x_admin_token)
    qs=[q for q in QUESTION_BANK if not subject or subject.lower() in q.get('subject','').lower()]
    return qs if admin else [safe_question(q) for q in qs]
@app.post('/api/student/join')
def join(data:Join):
    db=Session(); name=data.name.strip()
    st=db.query(Student).filter(Student.name==name).first()
    if not st: st=Student(name=name,class_name=data.class_name,roll=data.roll);db.add(st)
    else: st.class_name=data.class_name or st.class_name;st.roll=data.roll or st.roll
    db.commit();db.close();return {'name':name,'joined':True}
@app.get('/api/student/status')
async def student_status():return await public_state()
@app.post('/api/admin/start')
async def start(data:LiveConfig,x_admin_token:str=Header(default='')):
    require_admin(x_admin_token);state.update(live=True,subject=data.subject,timer_seconds=max(5,min(300,data.timer_seconds)),timer_started_at=None,time_remaining=None,revealed=False,points_per_correct=max(1,data.points_per_correct),question_index=0,question_id=None,session_id=secrets.token_hex(6));db=Session();db.query(Answer).delete();db.commit();db.close();await broadcast();return await public_state()
@app.post('/api/admin/select-question')
async def select_question(data:QuestionSelect,x_admin_token:str=Header(default='')):
    require_admin(x_admin_token);q=next((q for q in QUESTION_BANK if q['id']==data.question_id),None)
    if not q:raise HTTPException(404,'Question not found')
    state.update(question_id=q['id'],question_index=QUESTION_BANK.index(q),timer_started_at=None,time_remaining=None,revealed=False);await broadcast();return await public_state()
@app.post('/api/admin/timer/start')
async def timer_start(x_admin_token:str=Header(default='')):
    require_admin(x_admin_token)
    if not state['live'] or not state['question_id']:raise HTTPException(400,'Start a live quiz and select a question first')
    state['timer_started_at']=time.time();state['revealed']=False;await broadcast();return await public_state()
@app.post('/api/admin/timer/stop')
async def timer_stop(x_admin_token:str=Header(default='')):
    require_admin(x_admin_token);state['time_remaining']=max(0,state['timer_seconds']-(time.time()-state['timer_started_at'])) if state['timer_started_at'] else None;state['timer_started_at']=None;await broadcast();return await public_state()
@app.post('/api/admin/reveal')
async def reveal(x_admin_token:str=Header(default='')):
    require_admin(x_admin_token);state['revealed']=True;state['timer_started_at']=None;await broadcast();return await public_state()
@app.post('/api/admin/presentation')
async def presentation(data:Presentation,x_admin_token:str=Header(default='')):
    require_admin(x_admin_token);state['presentation']=data.enabled;await broadcast();return await public_state()
@app.post('/api/admin/next')
async def next_question(x_admin_token:str=Header(default='')):
    require_admin(x_admin_token);subject_questions=[q for q in QUESTION_BANK if state['subject'].lower() in q.get('subject','').lower()]
    current=next((i for i,q in enumerate(subject_questions) if q['id']==state['question_id']),-1);n=(current+1)%len(subject_questions) if subject_questions else -1
    if n>=0:state.update(question_id=subject_questions[n]['id'],question_index=n,timer_started_at=None,time_remaining=None,revealed=False)
    await broadcast();return await public_state()
@app.post('/api/admin/end')
async def end(x_admin_token:str=Header(default='')):
    require_admin(x_admin_token);state.update(live=False,timer_started_at=None,presentation=False);await broadcast();return await public_state()
@app.post('/api/student/answer')
async def answer(data:AnswerIn,x_student_name:str=Header(default='')):
    if not state['live'] or not state['timer_started_at'] or state['revealed']:raise HTTPException(400,'Answer window is not open')
    if time.time()-state['timer_started_at']>state['timer_seconds']:raise HTTPException(400,'Timer expired')
    if data.question_id!=state['question_id']:raise HTTPException(400,'Question has changed')
    q=next((q for q in QUESTION_BANK if q['id']==data.question_id),None)
    if not q:raise HTTPException(404,'Question not found')
    db=Session();prev=db.query(Answer).filter(Answer.student_name==x_student_name,Answer.question_id==data.question_id).first()
    if prev:db.close();raise HTTPException(409,'You already submitted this question')
    correct=data.chosen==q['correct'];db.add(Answer(student_name=x_student_name,question_id=data.question_id,chosen=data.chosen,correct=correct,elapsed=data.elapsed,points=state['points_per_correct'] if correct else 0));db.commit();db.close();await broadcast();return {'submitted':True,'correct':correct}
@app.get('/api/admin/results')
def results(x_admin_token:str=Header(default='')):
    require_admin(x_admin_token);db=Session();ans=db.query(Answer).all();students=db.query(Student).all();db.close();return {'leaderboard':make_leaderboard(ans),'students':[{'name':s.name,'class_name':s.class_name,'roll':s.roll} for s in students]}
@app.websocket('/ws')
async def websocket(ws:WebSocket):
    await ws.accept();ws_clients.add(ws)
    try:
        await ws.send_text(json.dumps(await public_state()))
        while True: await ws.receive_text()
    except WebSocketDisconnect:ws_clients.discard(ws)
