(() => {
    'use strict';
    const $ = id => document.getElementById(id),
        HOUSES = ['Raman House', 'Ashoka House', 'Tagore House', 'Subhash House'],
        STORE = 'quizArenaZip_v1';
    let bank = [],
        state = null,
        mode = 'house',
        timerId = null,
        pending = null,
        visible = new Set([0, 1, 2, 3]),
        audioCtx = null;
    const initial = () => ({
        settings: {
            mode: 'house',
            classes: ['6', '7'],
            sections: ['A', 'B'],
            timer: 30,
            points: 10
        },
        teams: [],
        questions: [],
        index: 0,
        selected: null,
        revealed: false,
        running: false,
        remaining: 30,
        responses: {},
        usedQuestions: [],
        started: false
    });

    function load() {
        try {
            return JSON.parse(localStorage.getItem(STORE)) || initial()
        } catch {
            return initial()
        }
    }
    state = load();
    installQuestionCodeStyles();

    function save() {
        localStorage.setItem(STORE, JSON.stringify(state));
        $('savedState').textContent = '● Progress saved on this browser'
    }

    function toast(s) {
        let t = $('toast');
        t.textContent = s;
        t.classList.add('show');
        setTimeout(() => t.classList.remove('show'), 2200)
    }

    function esc(s) {
        return String(s ?? '').replace(/[&<>"']/g, c => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        } [c]))
    }

    // Display Python questions with readable, preserved line breaks.
    function renderQuestionText(rawText) {
        const el = $('questionText');
        const value = String(rawText ?? '');
        const lines = value.split(/\r?\n/);

        if (lines.length > 1) {
            const prompt = lines.shift().trim();
            const code = lines.join('\n');

            el.classList.add('has-code-question');
            el.innerHTML =
                (prompt ? `<div class="qa-question-prompt">${esc(prompt)}</div>` : '') +
                `<pre class="qa-python-code"><code>${esc(code)}</code></pre>`;
        } else {
            el.classList.remove('has-code-question');
            el.textContent = value;
        }
    }

    function installQuestionCodeStyles() {
        if (document.getElementById('qa-question-code-styles')) return;
        const style = document.createElement('style');
        style.id = 'qa-question-code-styles';
        style.textContent = `
            #questionText.has-code-question {
                display: block;
                width: 100%;
                min-width: 0;
                line-height: 1.45;
                overflow-wrap: anywhere;
            }
            #questionText .qa-question-prompt {
                margin: 0 0 14px;
                font-size: 0.82em;
                font-weight: 700;
                line-height: 1.4;
            }
            #questionText .qa-python-code {
                display: block;
                box-sizing: border-box;
                width: 100%;
                max-width: 100%;
                margin: 0;
                padding: 16px 18px;
                overflow-x: auto;
                white-space: pre;
                tab-size: 4;
                border: 1px solid rgba(125, 155, 210, 0.24);
                border-radius: 14px;
                background: #081327;
                color: #edf3ff;
                font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
                font-size: clamp(14px, 1.5vw, 19px);
                font-weight: 600;
                line-height: 1.75;
                text-align: left;
                -webkit-overflow-scrolling: touch;
            }
            #questionText .qa-python-code code {
                font: inherit;
                color: inherit;
                white-space: inherit;
            }
            @media (max-width: 700px) {
                #questionText .qa-python-code {
                    padding: 12px;
                    font-size: 13px;
                    line-height: 1.65;
                }
                #questionText .qa-question-prompt {
                    font-size: 0.78em;
                }
            }
        `;
        document.head.appendChild(style);
    }

    function sound(ok) {
        try {
            if (!audioCtx) audioCtx = new(window.AudioContext || window.webkitAudioContext)();
            if (audioCtx.state === 'suspended') audioCtx.resume();

            const now = audioCtx.currentTime;
            const master = audioCtx.createGain();
            master.gain.setValueAtTime(0.9, now);
            master.connect(audioCtx.destination);

            const tone = (frequency, start, duration, volume, type = 'sine') => {
                const osc = audioCtx.createOscillator();
                const gain = audioCtx.createGain();
                osc.type = type;
                osc.frequency.setValueAtTime(frequency, now + start);
                gain.gain.setValueAtTime(0.0001, now + start);
                gain.gain.exponentialRampToValueAtTime(volume, now + start + 0.02);
                gain.gain.exponentialRampToValueAtTime(0.0001, now + start + duration);
                osc.connect(gain);
                gain.connect(master);
                osc.start(now + start);
                osc.stop(now + start + duration + 0.03);
            };

            if (ok) {
                tone(660, 0.00, 0.22, 0.48, 'sine');
                tone(830, 0.13, 0.24, 0.46, 'sine');
                tone(1046, 0.27, 0.42, 0.52, 'triangle');
            } else {
                tone(260, 0.00, 0.13, 0.55, 'square');
                tone(190, 0.17, 0.16, 0.52, 'square');
            }
            window.setTimeout(() => {
                try {
                    master.disconnect();
                } catch {}
            }, 1100);
        } catch (error) {
            console.warn('Quiz sound could not play:', error);
        }
    }

    function list(s) {
        return [...new Set(s.split(/[,\s;]+/).map(x => x.trim()).filter(Boolean))]
    }

    function classes() {
        return list($('classListInput').value).filter(x => /^[1-8]$/.test(x))
    }

    function sections() {
        return list($('sectionListInput').value).map(x => x.toUpperCase()).filter(x => /^[A-Z0-9_-]{1,12}$/.test(x))
    }

    function teams() {
        return mode === 'house' ? HOUSES.map((name, i) => ({
            id: 'h' + i,
            name,
            score: 0,
            correct: 0,
            attempted: 0
        })) : classes().flatMap(c => sections().map(s => ({
            id: 'c' + c + s,
            name: `Class ${c} · Section ${s}`,
            score: 0,
            correct: 0,
            attempted: 0
        })))
    }

    function currentTeam() {
        return state.teams[state.index % state.teams.length]
    }

    function currentQuestion() {
        return state.questions[state.index]
    }

    function responseKey() {
        return currentQuestion().id + '::' + currentTeam().id
    }

    function stopTimer() {
        clearInterval(timerId);
        timerId = null;
        state.running = false
    }

    function startTimer() {
        if (state.revealed) return;
        stopTimer();
        state.running = true;
        timerId = setInterval(() => {
            state.remaining--;
            if (state.remaining <= 0) {
                state.remaining = 0;
                stopTimer();
                answer(null, 'timeout')
            }
            renderQuiz();
            save()
        }, 1000);
        renderQuiz()
    }

    function show(id) {
        ['setup', 'quiz', 'results'].forEach(x => $(x).classList.toggle('hidden', x !== id));
        if (id === 'quiz') renderQuiz();
        if (id === 'setup') renderPreview()
    }

    function renderPreview() {
        let names = mode === 'house' ? HOUSES : classes().flatMap(c => sections().map(s => `Class ${c} · Section ${s}`));
        $('teamPreview').innerHTML = names.map((n, i) => `<div class="house-card"><div class="house-icon">${mode === 'house' ? n[0] : esc(n.slice(-1))}</div><div><b>${esc(n)}</b><small>${mode === 'house' ? 'House team' : 'Class section team'}</small></div><span class="house-state">Included ✓</span></div>`).join('');
        $('teamsSubtitle').textContent = mode === 'house' ? 'All four houses participate every time.' : 'Selected classes and sections become teams.'
    }

    function begin(resume = false) {
        stopTimer();
        if (!resume) {
            let qs = bank.filter(q => mode !== 'class' || sections().includes(q.section));
            if (!qs.length) {
                toast('No questions found for selected sections.');
                return
            }
            state = initial();
            state.settings = {
                mode,
                classes: mode === 'class' ? classes() : ['all'],
                sections: mode === 'class' ? sections() : [],
                timer: +$('timerSelect').value,
                points: +$('pointsSelect').value
            };
            state.questions = qs;
            state.teams = teams();
            state.remaining = state.settings.timer;
            state.started = true
        } else {
            mode = state.settings.mode
        }
        if (!state.teams.length) {
            toast('Add at least one team.');
            return
        }
        save();
        show('quiz');
        startTimer()
    }

    function score() {
        state.teams.forEach(t => {
            t.score = 0;
            t.correct = 0;
            t.attempted = 0
        });
        Object.values(state.responses).forEach(r => {
            if (!r || r.skipped) return;
            let t = state.teams.find(t => t.id === r.teamId);
            if (!t) return;
            t.attempted++;
            if (r.correct) {
                t.correct++;
                t.score += state.settings.points
            }
        })
    }

    function answer(i, kind = 'answer') {
        if (state.revealed) return;
        stopTimer();
        let q = currentQuestion(),
            t = currentTeam(),
            correct = i === q.correct;
        state.responses[responseKey()] = {
            teamId: t.id,
            selected: i,
            correct,
            kind
        };
        state.selected = i;
        state.revealed = true;
        score();
        if (kind !== 'reveal') sound(correct);
        save();
        renderQuiz()
    }

    function renderQuiz() {
        if (!state.questions.length) return;
        let q = currentQuestion(),
            team = currentTeam(),
            res = state.responses[responseKey()];
        $('quizModeLabel').textContent = state.settings.mode === 'house' ? 'HOUSE-WISE' : 'CLASS-WISE';
        $('turnBadge').textContent = 'TEAM TURN ' + (state.index % state.teams.length + 1);
        $('qCount').textContent = `QUESTION ${state.index + 1} / ${state.questions.length}`;
        $('qSubject').textContent = (q.subject || 'GENERAL KNOWLEDGE').toUpperCase();
        $('qClass').textContent = 'SECTION ' + q.section;
        $('currentTurnLabel').textContent = 'TURN: ' + team.name.toUpperCase();
        $('progress').style.width = ((state.index + 1) / state.questions.length * 100) + '%';
        $('questionType').textContent = `SECTION ${q.section} · QUESTION ${String(state.index + 1).padStart(2, '0')}`;
        $('sectionBadge').textContent = 'GROUP ' + q.section;
        $('teamTurnBadge').textContent = team.name.toUpperCase() + "'S TURN";
        renderQuestionText(q.text);
        $('timer').innerHTML = state.remaining + '<small>s</small>';
        $('answers').innerHTML = q.options.map((o, i) => {
            let c = 'answer';
            if (res && i === q.correct) c += ' correct';
            if (res && res.selected === i && !res.correct) c += ' incorrect';
            if (!res && state.selected === i) c += ' selected';
            let hide = !visible.has(i);
            return `<button class="${c}" data-answer="${i}" ${res || hide ? 'disabled' : ''} style="${hide ? 'visibility:hidden;pointer-events:none;' : ''}"><span class="letter">${'ABCD'[i] || i + 1}</span><span>${esc(o)}</span></button>`
        }).join('');
        document.querySelectorAll('[data-answer]').forEach(b => b.onclick = () => answer(+b.dataset.answer));
        $('answerFeedback').classList.toggle('hidden', !res);
        $('answerFeedback').className = 'feedback' + (res ? (res.correct ? ' feedback-correct' : ' feedback-wrong') : '') + (res ? '' : ' hidden');
        const impact = $('answerImpact');
        if (impact) {
            impact.className = 'answer-impact' + (res && !res.skipped && res.kind !== 'reveal' ? (res.correct ? ' impact-correct' : ' impact-wrong') : '');
            impact.innerHTML = res && !res.skipped && res.kind !== 'reveal' ?
                `<div class="impact-content"><span class="impact-emoji">${res.correct ? '🏆' : '😵‍💫'}</span><strong>${res.correct ? 'BRILLIANT! CORRECT!' : 'OOPS! NOT QUITE!'}</strong><small>${res.correct ? 'YOU DID IT!' : 'KEEP TRYING!'}</small></div>` :
                '';
        }
        $('answerFeedback').innerHTML = res ? (res.skipped ?
            '<div class="feedback-content"><span class="feedback-mascot">🤔</span><div><strong>Question skipped!</strong><p>Keep going — your next chance is waiting.</p></div></div>' :
            res.correct ?
            `<div class="feedback-content"><span class="feedback-mascot">🤩</span><div><strong>🎉 Awesome! Correct Answer!</strong><p>+${state.settings.points} points. You are doing great! 😄</p></div></div>` :
            `<div class="feedback-content"><span class="feedback-mascot">🥺</span><div><strong>Oops! Try Again Next Time! 💪</strong><p>${res.kind === 'timeout' ? '⏰ Time is up!' : 'That answer is not correct.'} No points this time.</p><p class="correct-answer-note">✅ Correct answer: <b>${'ABCD'[q.correct]}. ${esc(q.options[q.correct])}</b></p></div></div>`
        ) : '';
        $('startTimerBtn').classList.toggle('hidden', state.running || !!res);
        $('pauseTimerBtn').classList.toggle('hidden', !state.running);
        $('nextBtn').classList.toggle('hidden', !res);
        $('revealBtn').disabled = !!res;
        $('skipBtn').disabled = !!res;
        $('prevBtn').disabled = state.index === 0;
        $('activeTeams').innerHTML = state.teams.map((t, i) => `<div class="active-team ${t.id === team.id ? 'current' : ''}"><span>${esc(t.name)}</span><b>${t.score || 0} pts</b></div>`).join('');
        $('activeScore').textContent = team.name;
        $('activeRecord').textContent = `${team.correct || 0} correct · ${team.attempted || 0} attempted`;
        $('turnProgressText').textContent = `${state.index % state.teams.length + 1} / ${state.teams.length}`;
        $('turnProgressFill').style.width = ((state.index % state.teams.length + 1) / state.teams.length * 100) + '%';
        save()
    }

    function next() {
        stopTimer();
        if (state.index >= state.questions.length - 1) {
            showResultsPrompt();
            return
        }
        state.index++;
        state.remaining = state.settings.timer;
        state.selected = null;
        state.revealed = false;
        visible = new Set([0, 1, 2, 3]);
        save();
        renderQuiz();
        startTimer()
    }

    function showResultsPrompt() {
        stopTimer();
        pending = 'results';
        $('passwordInput').value = '';
        $('passwordError').textContent = '';
        $('passwordModal').classList.remove('hidden')
    }

    function renderResults() {
        score();
        let sorted = [...state.teams].sort((a, b) => b.score - a.score || b.correct - a.correct);
        $('winnerCard').innerHTML = `<span class="eyebrow">🏆 WINNER</span><h2>${esc(sorted[0]?.name || 'No team')}</h2><p>${sorted[0]?.score || 0} points · ${sorted[0]?.correct || 0} correct answers</p>`;
        $('finalScores').innerHTML = sorted.map((t, i) => `<div class="score-row"><span>${['🥇', '🥈', '🥉'][i] || '🏅'}</span><strong>${esc(t.name)}</strong><small>${t.correct} correct / ${t.attempted} attempted</small><b>${t.score} pts</b></div>`).join('')
    }

    function reset() {
        stopTimer();
        state = initial();
        save();
        show('setup');
        toast('Saved competition reset.')
    }
    document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => {
        mode = b.dataset.mode;
        document.querySelectorAll('[data-mode]').forEach(x => x.classList.toggle('active', x === b));
        $('classPicker').classList.toggle('hidden', mode !== 'class');
        renderPreview()
    });
    $('classListInput').oninput = renderPreview;
    $('sectionListInput').oninput = renderPreview;
    $('startBtn').onclick = () => begin();
    $('resumeBtn').onclick = () => state.started && state.questions.length ? begin(true) : toast('No saved competition found.');
    $('resetBtn').onclick = reset;
    $('backBtn').onclick = () => {
        stopTimer();
        show('setup')
    };
    $('fullscreenBtn').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
    $('startTimerBtn').onclick = startTimer;
    $('pauseTimerBtn').onclick = () => {
        stopTimer();
        renderQuiz()
    };
    $('resetTimerBtn').onclick = () => {
        stopTimer();
        state.remaining = state.settings.timer;
        save();
        renderQuiz()
    };
    $('revealBtn').onclick = () => answer(null, 'reveal');
    $('skipBtn').onclick = () => {
        stopTimer();
        state.responses[responseKey()] = {
            teamId: currentTeam().id,
            skipped: true,
            correct: false
        };
        next()
    };
    $('nextBtn').onclick = next;
    $('prevBtn').onclick = () => {
        if (state.index > 0) {
            stopTimer();
            state.index--;
            state.remaining = state.settings.timer;
            state.selected = null;
            state.revealed = false;
            visible = new Set([0, 1, 2, 3]);
            renderQuiz();
            startTimer()
        }
    };
    $('submitResultsBtn').onclick = showResultsPrompt;
    $('cancelPassword').onclick = () => $('passwordModal').classList.add('hidden');
    $('confirmPassword').onclick = () => {
        if ($('passwordInput').value !== '1234') {
            $('passwordError').textContent = 'Incorrect password. Try again.';
            return
        }
        $('passwordModal').classList.add('hidden');
        renderResults();
        show('results')
    };
    $('returnSetup').onclick = () => show('setup');
    $('newRound').onclick = () => begin(false);
    bank = [{
            "id": "py001",
            "subject": "Python · Input & Variables",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is printed when the user enters 12?\nage = int(input('Age: '))\nprint(age + 3)",
            "options": [
                "123",
                "15",
                "12",
                "TypeError"
            ],
            "correct": 1,
            "explanation": "input() returns text; int() converts '12' to 12, then 3 is added."
        },
        {
            "id": "py002",
            "subject": "Python · Input & Variables",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "Which line correctly converts keyboard input into an integer?\n# Store the entered number in n",
            "options": [
                "n = input(int())",
                "n = int(input('Enter number: '))",
                "int n = input()",
                "n = number(input())"
            ],
            "correct": 1,
            "explanation": "int(input()) converts the input string to an integer."
        },
        {
            "id": "py003",
            "subject": "Python · Operators",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is the output?\nprice = 250\nquantity = 3\ntotal = price * quantity\nprint(total)",
            "options": [
                "253",
                "750",
                "2503",
                "75"
            ],
            "correct": 1,
            "explanation": "The multiplication calculates 250 × 3 = 750."
        },
        {
            "id": "py004",
            "subject": "Python · Loops",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is printed?\nfor i in range(1, 4):\n    print(i * 2, end=' ')",
            "options": [
                "1 2 3",
                "2 4 6",
                "2 4 8",
                "1 4 9"
            ],
            "correct": 1,
            "explanation": "range(1, 4) produces 1, 2 and 3. Each value is multiplied by 2."
        },
        {
            "id": "py005",
            "subject": "Python · Loops",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is printed?\ntotal = 0\nfor i in range(2, 7, 2):\n    total += i\nprint(total)",
            "options": [
                "8",
                "10",
                "12",
                "14"
            ],
            "correct": 2,
            "explanation": "The loop adds 2 + 4 + 6, giving 12."
        },
        {
            "id": "py006",
            "subject": "Python · Loops",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "How many times does this loop execute?\nfor n in range(3, 15, 3):\n    print(n)",
            "options": [
                "3",
                "4",
                "5",
                "6"
            ],
            "correct": 1,
            "explanation": "The values are 3, 6, 9 and 12: four iterations."
        },
        {
            "id": "py007",
            "subject": "Python · Strings",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "Which expression extracts 'code' from the string below?\nword = 'python-code'",
            "options": [
                "word[0:4]",
                "word[7:11]",
                "word[6:10]",
                "word[-4:1]"
            ],
            "correct": 1,
            "explanation": "The characters c-o-d-e occupy indexes 7 through 10; the stop index 11 is excluded."
        },
        {
            "id": "py008",
            "subject": "Python · Strings",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is printed?\ntext = '  hello python  '\nprint(text.strip().title())",
            "options": [
                "  Hello Python  ",
                "Hello Python",
                "HELLO PYTHON",
                "hello python"
            ],
            "correct": 1,
            "explanation": "strip() removes surrounding spaces and title() capitalizes each word."
        },
        {
            "id": "py009",
            "subject": "Python · Lists",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "A shopping cart starts empty. Which statement adds 'Notebook' as one item?",
            "options": [
                "cart = []\ncart.extend('Notebook')",
                "cart = []\ncart.append('Notebook')",
                "cart = {}\ncart.add('Notebook')",
                "cart = ()\ncart.insert('Notebook')"
            ],
            "correct": 1,
            "explanation": "append() adds the complete string as one list element."
        },
        {
            "id": "py010",
            "subject": "Python · Lists",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is the output?\nmarks = [65, 80, 72]\nmarks[1] = 90\nprint(marks)",
            "options": [
                "[65, 80, 72]",
                "[90, 80, 72]",
                "[65, 90, 72]",
                "[65, 80, 90]"
            ],
            "correct": 2,
            "explanation": "List indexes start at 0, so index 1 updates the second value."
        },
        {
            "id": "py011",
            "subject": "Python · Lists",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is printed?\nitems = ['pen', 'book', 'bag']\nitems.pop(1)\nprint(items)",
            "options": [
                "['pen', 'book', 'bag']",
                "['pen', 'bag']",
                "['book', 'bag']",
                "['pen', 'book']"
            ],
            "correct": 1,
            "explanation": "pop(1) removes the item at index 1, which is 'book'."
        },
        {
            "id": "py012",
            "subject": "Python · Lists",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "Which code creates a new list containing only even numbers from nums?",
            "options": [
                "[n for n in nums if n % 2 == 0]",
                "[n for n in nums if n % 2 == 1]",
                "[n % 2 for n in nums]",
                "[nums if n % 2 == 0]"
            ],
            "correct": 0,
            "explanation": "The comprehension keeps values whose remainder after division by 2 is zero."
        },
        {
            "id": "py013",
            "subject": "Python · Lists",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is the output?\na = [2, 4]\nb = a\nb.append(6)\nprint(a)",
            "options": [
                "[2, 4]",
                "[2, 4, 6]",
                "[6]",
                "Error"
            ],
            "correct": 1,
            "explanation": "Both names refer to the same list object; modifying b also changes a."
        },
        {
            "id": "py014",
            "subject": "Python · Loops",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is printed?\nx = 1\nwhile x < 10:\n    print(x, end=' ')\n    x *= 2",
            "options": [
                "1 2 4 8",
                "1 2 4 8 16",
                "2 4 8",
                "1 3 5 7 9"
            ],
            "correct": 0,
            "explanation": "x doubles after each print: 1, 2, 4 and 8. Then x becomes 16 and the condition is false."
        },
        {
            "id": "py015",
            "subject": "Python · Lists",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is printed?\nvalues = [10, 20, 30, 40]\nprint(values[1:3])",
            "options": [
                "[10, 20]",
                "[20, 30]",
                "[20, 30, 40]",
                "[10, 20, 30]"
            ],
            "correct": 1,
            "explanation": "The slice includes indexes 1 and 2 and excludes index 3."
        },
        {
            "id": "py016",
            "subject": "Python · Dictionaries",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "A student record is stored as student = {'name': 'Riya', 'marks': 88}. Which expression reads the marks?",
            "options": [
                "student.marks",
                "student[marks]",
                "student['marks']",
                "student( marks )"
            ],
            "correct": 2,
            "explanation": "Dictionary values are accessed by their keys; the string key needs quotes."
        },
        {
            "id": "py017",
            "subject": "Python · Dictionaries",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is printed?\nstudent = {'name': 'Ravi', 'marks': 82}\nstudent['marks'] += 5\nprint(student['marks'])",
            "options": [
                "82",
                "5",
                "87",
                "Error"
            ],
            "correct": 2,
            "explanation": "The existing marks value is increased by 5, so 82 + 5 = 87."
        },
        {
            "id": "py018",
            "subject": "Python · Dictionaries",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "Which statement safely adds 5 to the existing 'score' value, assuming the key may be missing?",
            "options": [
                "data['score'] += 5",
                "data['score'] = data.get('score', 0) + 5",
                "data.add('score', 5)",
                "data.score.append(5)"
            ],
            "correct": 1,
            "explanation": "get('score', 0) provides a starting value if the key is absent."
        },
        {
            "id": "py019",
            "subject": "Python · Loops",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is printed?\ncount = 0\nfor n in range(1, 8):\n    if n % 2 == 0:\n        count += 1\nprint(count)",
            "options": [
                "3",
                "4",
                "7",
                "2"
            ],
            "correct": 0,
            "explanation": "The even values are 2, 4 and 6. The counter is increased three times."
        },
        {
            "id": "py020",
            "subject": "Python · Dictionaries",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is printed?\nprices = {'pen': 10, 'book': 40}\nprint(prices.get('bag', 0) + prices['pen'])",
            "options": [
                "0",
                "10",
                "40",
                "50"
            ],
            "correct": 1,
            "explanation": "The missing key 'bag' returns the default 0. Adding the pen price gives 10."
        },
        {
            "id": "py021",
            "subject": "Python · Loops",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is printed?\nfor i in range(5, 0, -2):\n    print(i, end=' ')",
            "options": [
                "5 4 3 2 1",
                "5 3 1",
                "1 3 5",
                "5 2"
            ],
            "correct": 1,
            "explanation": "The start is 5, the step is -2, and the stop value 0 is excluded."
        },
        {
            "id": "py022",
            "subject": "Python · Dictionaries",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is printed?\nmarks = {'Asha': 70, 'Ravi': 85, 'Mina': 90}\nprint(len(marks), max(marks.values()))",
            "options": [
                "3 90",
                "3 Mina",
                "2 90",
                "90 3"
            ],
            "correct": 0,
            "explanation": "There are three key-value pairs, and the highest value is 90."
        },
        {
            "id": "py023",
            "subject": "Python · Loops",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is printed?\ntotal = 0\nfor n in range(1, 5):\n    total += n\nprint(total)",
            "options": [
                "4",
                "10",
                "15",
                "1234"
            ],
            "correct": 1,
            "explanation": "The loop adds 1 + 2 + 3 + 4, producing 10."
        },
        {
            "id": "py024",
            "subject": "Python · Loops",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "How many stars are printed?\nfor row in range(3):\n    for col in range(4):\n        print('*', end='')",
            "options": [
                "3",
                "4",
                "7",
                "12"
            ],
            "correct": 3,
            "explanation": "The inner loop runs 4 times for each of 3 outer-loop iterations: 3 × 4 = 12."
        },
        {
            "id": "py025",
            "subject": "Python · Loops",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is printed?\nfor n in range(1, 6):\n    if n == 3:\n        continue\n    print(n, end=' ')",
            "options": [
                "1 2 3 4 5",
                "1 2 4 5",
                "3 4 5",
                "1 2"
            ],
            "correct": 1,
            "explanation": "continue skips the print for n == 3 and continues the loop."
        },
        {
            "id": "py026",
            "subject": "Python · Loops",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is printed?\nn = 10\nwhile n > 0:\n    n -= 3\nprint(n)",
            "options": [
                "1",
                "0",
                "-2",
                "-3"
            ],
            "correct": 2,
            "explanation": "n changes 10 → 7 → 4 → 1 → -2. The loop stops when n is no longer greater than 0."
        },
        {
            "id": "py027",
            "subject": "Python · Loops",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "Which code correctly calculates the factorial of positive integer n?",
            "options": [
                "result = 0\nfor i in range(1, n+1): result *= i",
                "result = 1\nfor i in range(1, n+1): result *= i",
                "result = 1\nfor i in range(n): result += i",
                "result = n\nfor i in range(n): result += i"
            ],
            "correct": 1,
            "explanation": "Factorial is a product, so start at 1 and multiply by each integer from 1 to n."
        },
        {
            "id": "py028",
            "subject": "Python · Dictionaries",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is printed?\ninfo = {'x': 4, 'y': 7}\ninfo['z'] = info['x'] + info['y']\nprint(info)",
            "options": [
                "{'x': 4, 'y': 7}",
                "{'z': 11}",
                "{'x': 4, 'y': 7, 'z': 11}",
                "Error"
            ],
            "correct": 2,
            "explanation": "A new key 'z' is added with the sum 4 + 7 = 11."
        },
        {
            "id": "py029",
            "subject": "Python · Loops",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is printed?\nfor i in range(1, 6):\n    if i == 4:\n        break\n    print(i, end=' ')",
            "options": [
                "1 2 3",
                "1 2 3 4 5",
                "4 5",
                "1 2"
            ],
            "correct": 0,
            "explanation": "break exits the loop when i becomes 4, so only 1, 2 and 3 are printed."
        },
        {
            "id": "py030",
            "subject": "Python · Dictionaries",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is printed?\nscores = {'A': 5, 'B': 8}\nfor key in scores:\n    print(key, end=' ')",
            "options": [
                "5 8",
                "A B",
                "A:5 B:8",
                "Error"
            ],
            "correct": 1,
            "explanation": "Looping directly over a dictionary visits its keys."
        },
        {
            "id": "py031",
            "subject": "Python · Loops",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is printed?\nresult = 1\nfor n in range(1, 5):\n    result *= n\nprint(result)",
            "options": [
                "10",
                "12",
                "24",
                "120"
            ],
            "correct": 2,
            "explanation": "The loop calculates 1 × 2 × 3 × 4 = 24."
        },
        {
            "id": "py032",
            "subject": "Python · Dictionaries",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is printed?\nstudent = {'name': 'Ira', 'marks': 91}\nprint('grade' in student)",
            "options": [
                "True",
                "False",
                "None",
                "KeyError"
            ],
            "correct": 1,
            "explanation": "The in operator checks dictionary keys. 'grade' is not a key."
        },
        {
            "id": "py033",
            "subject": "Python · Loops",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is printed?\ni = 1\nwhile i <= 4:\n    print(i ** 2, end=' ')\n    i += 1",
            "options": [
                "1 2 3 4",
                "1 4 9 16",
                "1 4 8 16",
                "2 4 6 8"
            ],
            "correct": 1,
            "explanation": "The loop prints the squares of 1, 2, 3 and 4."
        },
        {
            "id": "py034",
            "subject": "Python · Debugging",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "Why does this code raise an error?\nname = 'Asha'\nname[0] = 'U'",
            "options": [
                "Strings are immutable",
                "Indexing starts at 1",
                "name is a list",
                "upper() is missing"
            ],
            "correct": 0,
            "explanation": "Python strings cannot be changed by assigning to an index."
        },
        {
            "id": "py035",
            "subject": "Python · Debugging",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is the error in this code?\nif marks >= 40\n    print('Pass')",
            "options": [
                "Missing colon after condition",
                "Wrong comparison operator",
                "print needs brackets",
                "Indentation must be removed"
            ],
            "correct": 0,
            "explanation": "An if statement header must end with a colon."
        },
        {
            "id": "py036",
            "subject": "Python · Debugging",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is printed?\ntry:\n    number = int('12x')\nexcept ValueError:\n    print('Invalid number')",
            "options": [
                "12",
                "12x",
                "Invalid number",
                "Program prints nothing"
            ],
            "correct": 2,
            "explanation": "int('12x') raises ValueError, which is handled by the except block."
        },
        {
            "id": "py037",
            "subject": "Python · Debugging",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "Which exception should be handled when a user enters letters where an integer is expected?",
            "options": [
                "IndexError",
                "ValueError",
                "KeyError",
                "ZeroDivisionError"
            ],
            "correct": 1,
            "explanation": "int() raises ValueError when the string is not a valid integer."
        },
        {
            "id": "py038",
            "subject": "Python · Files",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "Which mode opens a text file for writing and replaces its existing contents?",
            "options": [
                "'r'",
                "'a'",
                "'w'",
                "'x'"
            ],
            "correct": 2,
            "explanation": "Write mode 'w' creates the file if needed and truncates an existing file."
        },
        {
            "id": "py039",
            "subject": "Python · Files",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "Which is the safest common pattern for reading a file and ensuring it is closed?",
            "options": [
                "f = open('data.txt'); print(f.read())",
                "with open('data.txt', 'r') as f:\n    data = f.read()",
                "read('data.txt')",
                "open('data.txt').close"
            ],
            "correct": 1,
            "explanation": "A with statement closes the file automatically when the block ends."
        },
        {
            "id": "py040",
            "subject": "Python · Files",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What does this code do?\nwith open('log.txt', 'a') as f:\n    f.write('Started\\n')",
            "options": [
                "Deletes the file",
                "Adds text at the end of the file",
                "Reads the file",
                "Renames the file"
            ],
            "correct": 1,
            "explanation": "Append mode writes new content at the end without replacing existing content."
        },
        {
            "id": "py041",
            "subject": "Python · Dictionaries",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is printed?\nitems = {'pen': 2, 'pencil': 3}\nitems.update({'pen': 5, 'eraser': 1})\nprint(items['pen'], len(items))",
            "options": [
                "2 2",
                "5 3",
                "5 4",
                "2 3"
            ],
            "correct": 1,
            "explanation": "update() changes pen to 5 and adds eraser. The dictionary has three keys."
        },
        {
            "id": "py042",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "A bill is ₹500. Apply a 10% discount. Which expression calculates the final bill?",
            "options": [
                "500 + 10 / 100",
                "500 - (500 * 10 / 100)",
                "500 * 10",
                "500 / 10 / 100"
            ],
            "correct": 1,
            "explanation": "Subtract 10 percent of 500 from the original amount."
        },
        {
            "id": "py043",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "Which code counts the number of vowels in a string s?",
            "options": [
                "sum(1 for ch in s.lower() if ch in 'aeiou')",
                "len(s)",
                "s.count('vowel')",
                "sum(s)"
            ],
            "correct": 0,
            "explanation": "The generator produces 1 for each character that is a vowel."
        },
        {
            "id": "py044",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "Which expression reverses the string 'NXTGEN'?",
            "options": [
                "'NXTGEN'.reverse()",
                "'NXTGEN'[::-1]",
                "'NXTGEN'[0]",
                "reverse('NXTGEN')"
            ],
            "correct": 1,
            "explanation": "A slice with step -1 traverses the string from end to beginning."
        },
        {
            "id": "py045",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "A list contains duplicate roll numbers. Which expression creates a collection of unique values?",
            "options": [
                "list(rolls)",
                "set(rolls)",
                "tuple(rolls * 2)",
                "rolls.sort()"
            ],
            "correct": 1,
            "explanation": "A set stores unique hashable values and removes duplicates."
        },
        {
            "id": "py046",
            "subject": "Python · Loops",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is printed?\nfor row in range(1, 4):\n    for col in range(row):\n        print('*', end='')\n    print()",
            "options": [
                "One, two, then three stars on separate lines",
                "Three stars on every line",
                "Six stars on one line",
                "One star on three lines"
            ],
            "correct": 0,
            "explanation": "The outer loop runs three times; the inner loop prints row stars each time."
        },
        {
            "id": "py047",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "Which built-in function is best for calculating the total of a list of marks?",
            "options": [
                "count()",
                "sum()",
                "total()",
                "addall()"
            ],
            "correct": 1,
            "explanation": "sum() returns the arithmetic total of numeric items."
        },
        {
            "id": "py048",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "A program must display the highest of three values a, b and c. Which expression is correct?",
            "options": [
                "max(a, b, c)",
                "high(a, b, c)",
                "a.maximum(b, c)",
                "sort(a, b, c)[0]"
            ],
            "correct": 0,
            "explanation": "max() accepts multiple comparable arguments and returns the largest."
        },
        {
            "id": "py049",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is printed?\ntext = 'banana'\nprint(text.replace('a', 'o', 2))",
            "options": [
                "bonona",
                "bonana",
                "banana",
                "bononoa"
            ],
            "correct": 0,
            "explanation": "replace('a', 'o', 2) replaces only the first two occurrences of 'a', producing 'bonona'."
        },
        {
            "id": "py050",
            "subject": "Python · Dictionaries",
            "classId": "all",
            "section": "A",
            "rapidFire": false,
            "text": "What is printed?\ncounts = {'red': 2, 'blue': 4}\ncounts['red'] = counts.get('red', 0) + 3\nprint(counts['red'])",
            "options": [
                "2",
                "3",
                "4",
                "5"
            ],
            "correct": 3,
            "explanation": "get('red', 0) returns 2; adding 3 updates the value to 5."
        },
        {
            "id": "py051",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "A list of marks is [40, 55, 70]. What is printed by print(sum(marks) / len(marks))?",
            "options": [
                "55.0",
                "165",
                "3",
                "70.0"
            ],
            "correct": 0,
            "explanation": "The average is (40 + 55 + 70) / 3 = 55.0."
        },
        {
            "id": "py052",
            "subject": "Python · Loops",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\nfor n in range(1, 6):\n    if n % 2:\n        continue\n    print(n, end=' ')",
            "options": [
                "1 3 5",
                "2 4",
                "1 2 3 4 5",
                "2 3 4"
            ],
            "correct": 1,
            "explanation": "continue skips odd numbers. Only 2 and 4 are printed."
        },
        {
            "id": "py053",
            "subject": "Python · Dictionaries",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\nresult = {}\nfor n in range(1, 4):\n    result[n] = n * n\nprint(result[2])",
            "options": [
                "2",
                "4",
                "6",
                "9"
            ],
            "correct": 1,
            "explanation": "The loop stores each number's square. The value for key 2 is 4."
        },
        {
            "id": "py054",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "Which code finds the second item from the end of list data?",
            "options": [
                "data[-1]",
                "data[-2]",
                "data[2]",
                "data[len(data)]"
            ],
            "correct": 1,
            "explanation": "Negative index -2 selects the second-last element."
        },
        {
            "id": "py055",
            "subject": "Python · Loops",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\nx = 0\nfor i in range(1, 4):\n    for j in range(1, 3):\n        x += 1\nprint(x)",
            "options": [
                "3",
                "5",
                "6",
                "9"
            ],
            "correct": 2,
            "explanation": "The inner loop runs twice for each of three outer iterations: 3 × 2 = 6."
        },
        {
            "id": "py056",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "Which code checks whether a number n is divisible by both 3 and 5?",
            "options": [
                "n % 3 == 0 or n % 5 == 0",
                "n / 3 == 0 and n / 5 == 0",
                "n % 3 == 0 and n % 5 == 0",
                "n == 3 and n == 5"
            ],
            "correct": 2,
            "explanation": "Both remainders must be zero, so the conditions are joined with and."
        },
        {
            "id": "py057",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\nvalues = [5, 1, 5, 2]\nvalues.sort()\nprint(values[-1])",
            "options": [
                "1",
                "2",
                "5",
                "-1"
            ],
            "correct": 2,
            "explanation": "sort() arranges the list in ascending order; the last item is the maximum."
        },
        {
            "id": "py058",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "Which expression converts the string '42' to a floating-point number?",
            "options": [
                "str('42')",
                "float('42')",
                "int.float('42')",
                "decimal('42')"
            ],
            "correct": 1,
            "explanation": "float() converts a valid numeric string into a float."
        },
        {
            "id": "py059",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "A program should print 'Pass' only if marks are at least 40 and attendance is at least 75. Which condition is correct?",
            "options": [
                "marks >= 40 or attendance >= 75",
                "marks > 40 and attendance > 75",
                "marks >= 40 and attendance >= 75",
                "marks == 40 and attendance == 75"
            ],
            "correct": 2,
            "explanation": "Both minimum requirements must be satisfied, including the boundary values."
        },
        {
            "id": "py060",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\nfor i in range(1, 4):\n    print('#' * i)",
            "options": [
                "### then ## then #",
                "# then ## then ###",
                "### three times",
                "# ## ### on one line"
            ],
            "correct": 1,
            "explanation": "The loop prints one, two, then three hash symbols on separate lines."
        },
        {
            "id": "py061",
            "subject": "Python · Dictionaries",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\nwords = ['cat', 'dog']\nlengths = {word: len(word) for word in words}\nprint(lengths['dog'])",
            "options": [
                "2",
                "3",
                "4",
                "'dog'"
            ],
            "correct": 1,
            "explanation": "The dictionary comprehension stores each word with its length. len('dog') is 3."
        },
        {
            "id": "py062",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\ndef update(x):\n    x = x + 5\n    return x\nn = 10\nupdate(n)\nprint(n)",
            "options": [
                "15",
                "10",
                "5",
                "None"
            ],
            "correct": 1,
            "explanation": "Integers are immutable; assigning to local x does not change n."
        },
        {
            "id": "py063",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "Which line removes all spaces from both ends of the user-entered string name?",
            "options": [
                "name.remove(' ')",
                "name.strip()",
                "name.split(' ')",
                "name.clear()"
            ],
            "correct": 1,
            "explanation": "strip() removes leading and trailing whitespace."
        },
        {
            "id": "py064",
            "subject": "Python · Loops",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\nvalue = 1\nwhile value < 20:\n    value += value\nprint(value)",
            "options": [
                "16",
                "20",
                "32",
                "40"
            ],
            "correct": 2,
            "explanation": "The values are 1, 2, 4, 8, 16 and then 32. The loop stops at 32."
        },
        {
            "id": "py065",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "Which code prints the multiplication table of n from 1 to 10?",
            "options": [
                "for i in range(1, 11): print(n * i)",
                "for i in range(10): print(n + i)",
                "for i in range(1, 10): print(n)",
                "while n: print(n * 10)"
            ],
            "correct": 0,
            "explanation": "range(1, 11) includes 1 through 10, and n * i calculates each product."
        },
        {
            "id": "py066",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\nnums = [1, 2, 3, 4, 5]\nprint(nums[::2])",
            "options": [
                "[1, 2, 3, 4, 5]",
                "[1, 3, 5]",
                "[2, 4]",
                "[5, 3, 1]"
            ],
            "correct": 1,
            "explanation": "A slice step of 2 selects every second item starting at index 0."
        },
        {
            "id": "py067",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "Which statement handles both a missing file and other operating-system file errors?",
            "options": [
                "except FileNotFoundError only",
                "except OSError",
                "except SyntaxError",
                "except NameError"
            ],
            "correct": 1,
            "explanation": "FileNotFoundError is a subclass of OSError, which handles common OS-level file errors."
        },
        {
            "id": "py068",
            "subject": "Python · Dictionaries",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\ndata = {'a': 10, 'b': 20, 'c': 30}\ntotal = 0\nfor value in data.values():\n    total += value\nprint(total)",
            "options": [
                "30",
                "50",
                "60",
                "10"
            ],
            "correct": 2,
            "explanation": "values() returns 10, 20 and 30. Their sum is 60."
        },
        {
            "id": "py069",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "Which code safely gets a number from the user and asks again if the input is invalid? ",
            "options": [
                "while True:\n    try:\n        n = int(input())\n        break\n    except ValueError:\n        print('Enter a whole number')",
                "n = int(input())\nexcept ValueError: pass",
                "n = input(int)",
                "if int(input()): pass"
            ],
            "correct": 0,
            "explanation": "The try/except catches invalid conversion and the loop retries until conversion succeeds."
        },
        {
            "id": "py070",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\nletters = ['x', 'y']\ncopy_letters = letters.copy()\ncopy_letters.append('z')\nprint(letters)",
            "options": [
                "['x', 'y', 'z']",
                "['x', 'y']",
                "['z']",
                "Error"
            ],
            "correct": 1,
            "explanation": "copy() creates a separate shallow list, so appending to the copy does not change the original."
        },
        {
            "id": "py071",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "Which function call sorts a list in place in descending order?",
            "options": [
                "data.sort(reverse=True)",
                "sorted(data, reverse=False)",
                "data.reverse(sort=True)",
                "data.sort(desc=True)"
            ],
            "correct": 0,
            "explanation": "list.sort(reverse=True) sorts the original list from largest to smallest."
        },
        {
            "id": "py072",
            "subject": "Python · Loops",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\nfor i in range(1, 4):\n    for j in range(i):\n        print(j, end='')\n    print()",
            "options": [
                "0 / 01 / 012",
                "1 / 12 / 123",
                "0 / 1 / 2",
                "012 on one line"
            ],
            "correct": 0,
            "explanation": "For i = 1, 2, 3 the inner loop prints 0; then 01; then 012, each on a new line."
        },
        {
            "id": "py073",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "Which expression safely returns the first character only when text is not empty?",
            "options": [
                "text[0] if text else ''",
                "text[1] if text else None",
                "text.first()",
                "if text[0] else ''"
            ],
            "correct": 0,
            "explanation": "The conditional expression checks that text is non-empty before indexing."
        },
        {
            "id": "py074",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\ntry:\n    value = 10 // 3\nexcept ZeroDivisionError:\n    value = 0\nelse:\n    value += 1\nprint(value)",
            "options": [
                "3",
                "4",
                "0",
                "3.33"
            ],
            "correct": 1,
            "explanation": "The try block succeeds with 3; else runs and increments the value to 4."
        },
        {
            "id": "py075",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "Which statement writes the list ['A', 'B'] as text to a file, assuming f is already open for writing?",
            "options": [
                "f.write(['A', 'B'])",
                "f.write(str(['A', 'B']))",
                "f.read(['A', 'B'])",
                "f.append(['A', 'B'])"
            ],
            "correct": 1,
            "explanation": "write() expects a string; str() converts the list representation to text."
        },
        {
            "id": "py076",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\nnums = [1, 2, 3]\nprint(list(map(lambda x: x + 10, nums)))",
            "options": [
                "[1, 2, 3]",
                "[11, 12, 13]",
                "[10, 20, 30]",
                "[11, 22, 33]"
            ],
            "correct": 1,
            "explanation": "map() applies the lambda to each element, adding 10."
        },
        {
            "id": "py077",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "Which line checks whether the file object f has reached the end after reading all its contents?",
            "options": [
                "f.closed",
                "f.tell()",
                "f.read() == ''",
                "f.name == ''"
            ],
            "correct": 2,
            "explanation": "A further read at end-of-file returns an empty string for a text file."
        },
        {
            "id": "py078",
            "subject": "Python · Dictionaries",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\nrecord = {'name': 'Neha', 'marks': [60, 70]}\nrecord['marks'].append(80)\nprint(record['marks'][-1])",
            "options": [
                "60",
                "70",
                "80",
                "3"
            ],
            "correct": 2,
            "explanation": "append(80) adds 80 to the end of the marks list."
        },
        {
            "id": "py079",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\nnums = [2, 4, 6]\nprint(sum(nums) / len(nums))",
            "options": [
                "4.0",
                "12",
                "6.0",
                "3"
            ],
            "correct": 0,
            "explanation": "The average is 12 divided by 3, which is 4.0."
        },
        {
            "id": "py080",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "Which code returns True when a password has at least 8 characters?",
            "options": [
                "len(password) >= 8",
                "password >= 8",
                "password.count() > 8",
                "len(password) > 8"
            ],
            "correct": 0,
            "explanation": "The requirement says at least 8, so the comparison is greater than or equal to 8."
        },
        {
            "id": "py081",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\ntext = 'school'\nprint(text[1:5:2])",
            "options": [
                "'co'",
                "'ch'",
                "'ho'",
                "'col'"
            ],
            "correct": 0,
            "explanation": "Indexes 1 and 3 are selected, producing 'co'."
        },
        {
            "id": "py082",
            "subject": "Python · Loops",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\nnums = [2, 3, 4]\nanswer = 0\nfor n in nums:\n    answer += n * n\nprint(answer)",
            "options": [
                "9",
                "20",
                "25",
                "29"
            ],
            "correct": 3,
            "explanation": "The loop adds the squares: 2² + 3² + 4² = 4 + 9 + 16 = 29."
        },
        {
            "id": "py083",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\nx = [1, 2, 3]\ny = x[:]\ny[0] = 99\nprint(x)",
            "options": [
                "[99, 2, 3]",
                "[1, 2, 3]",
                "[99]",
                "Error"
            ],
            "correct": 1,
            "explanation": "The slice x[:] creates a separate shallow copy of the list."
        },
        {
            "id": "py084",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "Which statement correctly tests whether a value is not present in a list items?",
            "options": [
                "value not in items",
                "value != items",
                "not items[value]",
                "items.has_not(value)"
            ],
            "correct": 0,
            "explanation": "The not in membership operator returns True when the value is absent."
        },
        {
            "id": "py085",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\nfor i, name in enumerate(['Asha', 'Ravi'], start=1):\n    print(i, name)",
            "options": [
                "0 Asha then 1 Ravi",
                "1 Asha then 2 Ravi",
                "Asha 1 then Ravi 2",
                "1 Ravi then 2 Asha"
            ],
            "correct": 1,
            "explanation": "enumerate(..., start=1) supplies indexes beginning at 1."
        },
        {
            "id": "py086",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "Which code creates a list of names in uppercase?",
            "options": [
                "[name.upper() for name in names]",
                "names.upper()",
                "[upper(name)]",
                "names = uppercase(names)"
            ],
            "correct": 0,
            "explanation": "The list comprehension calls upper() for each string."
        },
        {
            "id": "py087",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\nvalues = [4, 7, 2]\nvalues.sort()\nprint(values[0])",
            "options": [
                "4",
                "7",
                "2",
                "0"
            ],
            "correct": 2,
            "explanation": "After ascending sort, the smallest value is at index 0."
        },
        {
            "id": "py088",
            "subject": "Python · Dictionaries",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\nstock = {'book': 4, 'pen': 10}\nstock['book'] -= 1\nstock['pen'] += 2\nprint(stock['book'] + stock['pen'])",
            "options": [
                "13",
                "14",
                "15",
                "16"
            ],
            "correct": 2,
            "explanation": "The updated values are book = 3 and pen = 12; their sum is 15."
        },
        {
            "id": "py089",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\ncount = 0\nfor ch in 'NXTGEN':\n    if ch in 'AEIOU':\n        count += 1\nprint(count)",
            "options": [
                "0",
                "1",
                "2",
                "6"
            ],
            "correct": 1,
            "explanation": "Only E is a vowel in NXTGEN, so the count is 1."
        },
        {
            "id": "py090",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "Which code removes all negative numbers from a list without changing the original list?",
            "options": [
                "positive = [n for n in nums if n >= 0]",
                "nums.remove(-1)",
                "positive = nums.clear()",
                "positive = [n for n in nums if n < 0]"
            ],
            "correct": 0,
            "explanation": "The comprehension builds a new list containing zero and positive values."
        },
        {
            "id": "py091",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\nprint('banana'.replace('na', 'NA'))",
            "options": [
                "baNANA",
                "baNAna",
                "banana",
                "BANANA"
            ],
            "correct": 0,
            "explanation": "Both non-overlapping occurrences of 'na' are replaced, producing 'baNANA'."
        },
        {
            "id": "py092",
            "subject": "Python · Loops",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\nn = 1\nwhile n < 50:\n    n *= 3\nprint(n)",
            "options": [
                "27",
                "54",
                "81",
                "45"
            ],
            "correct": 2,
            "explanation": "n becomes 3, 9, 27 and then 81. Since 81 is not less than 50, the loop stops."
        },
        {
            "id": "py093",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\nprint(any([0, '', None, 5]))",
            "options": [
                "True",
                "False",
                "5",
                "None"
            ],
            "correct": 0,
            "explanation": "any() returns True because at least one item, 5, is truthy."
        },
        {
            "id": "py094",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "Which code converts a list of numeric strings ['2', '3', '4'] into integers?",
            "options": [
                "list(map(int, values))",
                "int(values)",
                "values.to_int()",
                "[str(v) for v in values]"
            ],
            "correct": 0,
            "explanation": "map(int, values) converts each string to an integer; list() collects the results."
        },
        {
            "id": "py095",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\na = [1, 2, 3]\nprint(a is a[:])",
            "options": [
                "True",
                "False",
                "[1, 2, 3]",
                "Error"
            ],
            "correct": 1,
            "explanation": "a[:] creates a different list object, so identity comparison is False."
        },
        {
            "id": "py096",
            "subject": "Python · Dictionaries",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\nprices = {'apple': 20, 'mango': 30}\nfor name, price in prices.items():\n    print(name, price)",
            "options": [
                "Only the values are printed",
                "Each key and its value are printed",
                "Only the keys are printed",
                "The dictionary is deleted"
            ],
            "correct": 1,
            "explanation": "items() provides each key-value pair, so both name and price are printed."
        },
        {
            "id": "py097",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\ndef greet(name='Student'):\n    return 'Hello ' + name\nprint(greet())",
            "options": [
                "Hello",
                "Hello Student",
                "Student",
                "TypeError"
            ],
            "correct": 1,
            "explanation": "The default argument is used when greet() is called without a value."
        },
        {
            "id": "py098",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "Which code gets both keys and values while looping through dictionary scores?",
            "options": [
                "for k, v in scores.items():",
                "for k, v in scores.keys():",
                "for k, v in scores.values():",
                "for k, v in scores.get(): "
            ],
            "correct": 0,
            "explanation": "items() yields key-value pairs that can be unpacked into k and v."
        },
        {
            "id": "py099",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "What is printed?\nx = 7\nprint('Pass' if x >= 5 else 'Retry')",
            "options": [
                "Pass",
                "Retry",
                "7",
                "True"
            ],
            "correct": 0,
            "explanation": "Since 7 is at least 5, the conditional expression returns 'Pass'."
        },
        {
            "id": "py100",
            "subject": "Python · Practical Logic",
            "classId": "all",
            "section": "B",
            "rapidFire": false,
            "text": "A function should return the larger of two numbers. Which implementation is correct?",
            "options": [
                "def larger(a, b): return a if a > b else b",
                "def larger(a, b): print(a + b)",
                "def larger(a, b): return a + b",
                "def larger(a, b): return a < b"
            ],
            "correct": 0,
            "explanation": "The conditional expression returns a when a is greater; otherwise it returns b."
        }
    ]

    renderPreview();
    $('questionBankHint').textContent = bank.length + ' MCQs loaded · Groups A and B';
    mode = state.settings.mode || 'house';
    $('classListInput').value = (state.settings.classes || ['6', '7']).filter(x => x !== 'all').join(', ') || '6,7';
    $('sectionListInput').value = (state.settings.sections || ['A', 'B']).join(',') || 'A,B';
    $('timerSelect').value = state.settings.timer || 30;
    $('pointsSelect').value = state.settings.points || 10;
    $('classPicker').classList.toggle('hidden', mode !== 'class');
    document.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
    renderPreview();
})();