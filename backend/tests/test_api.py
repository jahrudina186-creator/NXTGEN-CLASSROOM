import os
os.environ.setdefault('ADMIN_PASSWORD','test-password')
os.environ.setdefault('DATABASE_URL','sqlite:///./pytest_nxtgen.db')
from fastapi.testclient import TestClient
from app.main import app
client=TestClient(app)
def test_health_has_seed_bank():
    r=client.get('/api/health');assert r.status_code==200;assert r.json()['question_count']==100
def test_admin_login_and_answer_key_privacy():
    login=client.post('/api/admin/login',json={'password':os.environ['ADMIN_PASSWORD']});assert login.status_code==200
    h={'X-Admin-Token':login.json()['token']}
    bank=client.get('/api/questions?admin=true',headers=h);assert bank.status_code==200
    q=bank.json()[0]
    client.post('/api/admin/start',json={'subject':'Python','timer_seconds':45,'points_per_correct':10},headers=h)
    client.post('/api/admin/select-question',json={'question_id':q['id']},headers=h)
    client.post('/api/admin/timer/start',headers=h)
    public=client.get('/api/student/status').json()['question']
    assert 'correct' not in public and 'explanation' not in public
    client.post('/api/admin/reveal',headers=h)
    public=client.get('/api/student/status').json()['question']
    assert 'correct' not in public and 'explanation' not in public
