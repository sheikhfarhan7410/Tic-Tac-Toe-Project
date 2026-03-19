/**
 * TIC-TAC-TOE
 * Retro Arcade Edition
 *
 * Modules:
 *  - AudioEngine  — web-audio sound effects
 *  - State        — single source of truth
 *  - AI           — minimax with α-β pruning
 *  - Board        — DOM rendering helpers
 *  - Game         — core turn/win/reset logic
 */

'use strict';

/* ─────────────────────────────────────────
   AUDIO ENGINE
   Tiny procedural sounds via Web Audio API.
   No assets required.
───────────────────────────────────────── */
const AudioEngine = (() => {
  let ctx = null;

  // Lazy-init so we respect autoplay policy
  const getCtx = () => {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    return ctx;
  };

  const playTone = (freq, type, duration, gain = 0.18, startDelay = 0) => {
    try {
      const ac  = getCtx();
      const osc = ac.createOscillator();
      const env = ac.createGain();

      osc.connect(env);
      env.connect(ac.destination);

      osc.type      = type;
      osc.frequency.setValueAtTime(freq, ac.currentTime + startDelay);

      env.gain.setValueAtTime(0, ac.currentTime + startDelay);
      env.gain.linearRampToValueAtTime(gain, ac.currentTime + startDelay + 0.01);
      env.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + startDelay + duration);

      osc.start(ac.currentTime + startDelay);
      osc.stop(ac.currentTime + startDelay + duration + 0.01);
    } catch (_) { /* silently ignore if audio not supported */ }
  };

  return {
    move() {
      playTone(440, 'square', 0.07, 0.12);
    },
    win() {
      // ascending arpeggio
      [523, 659, 784, 1046].forEach((f, i) => {
        playTone(f, 'sine', 0.18, 0.15, i * 0.09);
      });
    },
    draw() {
      playTone(220, 'sawtooth', 0.3, 0.1);
      playTone(180, 'sawtooth', 0.3, 0.08, 0.1);
    },
    aiMove() {
      playTone(320, 'triangle', 0.07, 0.09);
    },
  };
})();


/* ─────────────────────────────────────────
   STATE
   All mutable game data lives here.
───────────────────────────────────────── */
const State = {
  board:     Array(9).fill(null),   // null | 'X' | 'O'
  current:   'X',                   // whose turn
  vsAI:      false,                 // AI mode toggle
  over:      false,                 // game ended?
  scores:    { X: 0, O: 0 },
  winLine:   null,                  // array of 3 indices if someone won

  reset() {
    this.board   = Array(9).fill(null);
    this.current = 'X';
    this.over    = false;
    this.winLine = null;
  },
};


/* ─────────────────────────────────────────
   AI — Minimax with alpha-beta pruning
   Plays as 'O' (the AI player).
───────────────────────────────────────── */
const AI = (() => {
  // All possible winning combinations
  const WIN_LINES = [
    [0,1,2],[3,4,5],[6,7,8],   // rows
    [0,3,6],[1,4,7],[2,5,8],   // cols
    [0,4,8],[2,4,6],           // diags
  ];

  /**
   * Returns +10 / -10 / 0 for terminal board states.
   * depth is used to prefer faster wins.
   */
  const score = (board, depth) => {
    for (const [a,b,c] of WIN_LINES) {
      if (board[a] && board[a] === board[b] && board[a] === board[c]) {
        return board[a] === 'O' ? 10 - depth : depth - 10;
      }
    }
    return 0;
  };

  /**
   * Minimax with α-β pruning.
   * isMax = true when it's 'O's turn (AI maximises).
   */
  const minimax = (board, depth, isMax, alpha, beta) => {
    const s = score(board, depth);
    if (s !== 0 || board.every(Boolean)) return s;

    if (isMax) {
      let best = -Infinity;
      for (let i = 0; i < 9; i++) {
        if (!board[i]) {
          board[i] = 'O';
          best = Math.max(best, minimax(board, depth + 1, false, alpha, beta));
          board[i] = null;
          alpha = Math.max(alpha, best);
          if (beta <= alpha) break; // β cut-off
        }
      }
      return best;
    } else {
      let best = Infinity;
      for (let i = 0; i < 9; i++) {
        if (!board[i]) {
          board[i] = 'X';
          best = Math.min(best, minimax(board, depth + 1, true, alpha, beta));
          board[i] = null;
          beta = Math.min(beta, best);
          if (beta <= alpha) break; // α cut-off
        }
      }
      return best;
    }
  };

  return {
    /**
     * Returns the best cell index for 'O'.
     */
    bestMove(board) {
      let best      = -Infinity;
      let bestIndex = -1;

      for (let i = 0; i < 9; i++) {
        if (!board[i]) {
          board[i] = 'O';
          const val = minimax(board, 0, false, -Infinity, Infinity);
          board[i] = null;
          if (val > best) {
            best      = val;
            bestIndex = i;
          }
        }
      }
      return bestIndex;
    },
  };
})();


/* ─────────────────────────────────────────
   BOARD — DOM helpers
───────────────────────────────────────── */
const Board = (() => {
  const boardEl   = document.getElementById('board');
  const cells     = Array.from(boardEl.querySelectorAll('.cell'));
  const statusEl  = document.getElementById('status-text');
  const scoreXEl  = document.getElementById('score-x');
  const scoreOEl  = document.getElementById('score-o');
  const oLabelEl  = document.getElementById('o-label');
  const modeLabelEl = document.getElementById('mode-label');
  const btnMode   = document.getElementById('btn-mode');

  return {
    cells,

    /**
     * Render a single cell: add class + text content.
     */
    markCell(index, player) {
      const cell = cells[index];
      cell.classList.add(player.toLowerCase(), 'taken', 'flash');
      cell.textContent = player;
      cell.setAttribute('aria-label', `Cell ${index + 1}: ${player}`);
      setTimeout(() => cell.classList.remove('flash'), 220);
    },

    /**
     * Highlight winning cells in green.
     */
    showWinLine(indices) {
      indices.forEach(i => cells[i].classList.add('winner'));
    },

    /**
     * Update the status bar text + colour class.
     */
    setStatus(text, cls = '') {
      statusEl.className = cls ? `status-${cls}` : '';
      statusEl.textContent = text;
    },

    /**
     * Append a small pulsing dot to signal AI is "thinking".
     */
    showAIThinking() {
      const dot = document.createElement('span');
      dot.className = 'ai-thinking';
      dot.id = 'ai-dot';
      statusEl.appendChild(dot);
    },

    removeAIThinking() {
      const dot = document.getElementById('ai-dot');
      if (dot) dot.remove();
    },

    /**
     * Lock the whole board so no more clicks go through.
     */
    lock()   { boardEl.classList.add('disabled'); },
    unlock() { boardEl.classList.remove('disabled'); },

    /**
     * Full visual reset — clear all cell states.
     */
    reset() {
      cells.forEach(cell => {
        cell.className = 'cell';
        cell.textContent = '';
        cell.setAttribute('aria-label', `Cell ${+cell.dataset.index + 1}`);
      });
      this.unlock();
    },

    /**
     * Animate a score change with a brief bump class.
     */
    updateScores(scores) {
      scoreXEl.textContent = String(scores.X).padStart(2, '0');
      scoreOEl.textContent = String(scores.O).padStart(2, '0');
    },

    bumpScore(player) {
      const el = player === 'X' ? scoreXEl : scoreOEl;
      el.classList.add('bump');
      setTimeout(() => el.classList.remove('bump'), 300);
    },

    /**
     * Update the AI/2P toggle label + button state.
     */
    syncModeButton(vsAI) {
      modeLabelEl.textContent = vsAI ? '2 PLAYERS' : 'VS AI';
      btnMode.classList.toggle('active', vsAI);
      oLabelEl.textContent = vsAI ? 'PLAYER O' : 'COMPUTER';
    },
  };
})();


/* ─────────────────────────────────────────
   GAME — core logic
───────────────────────────────────────── */
const Game = (() => {
  const WIN_LINES = [
    [0,1,2],[3,4,5],[6,7,8],
    [0,3,6],[1,4,7],[2,5,8],
    [0,4,8],[2,4,6],
  ];

  /**
   * Check the board for a winner.
   * Returns { winner: 'X'|'O', line: [i,j,k] } or null.
   */
  const checkWinner = (board) => {
    for (const line of WIN_LINES) {
      const [a,b,c] = line;
      if (board[a] && board[a] === board[b] && board[a] === board[c]) {
        return { winner: board[a], line };
      }
    }
    return null;
  };

  /**
   * Handle a move at a given cell index.
   * Works for both human and AI moves.
   */
  const makeMove = (index) => {
    if (State.over || State.board[index]) return;

    // Place the piece
    State.board[index] = State.current;
    Board.markCell(index, State.current);
    AudioEngine.move();

    // Evaluate board
    const result = checkWinner(State.board);

    if (result) {
      // Someone won
      handleWin(result);
    } else if (State.board.every(Boolean)) {
      // All cells filled, no winner
      handleDraw();
    } else {
      // Continue — switch turn
      State.current = State.current === 'X' ? 'O' : 'X';
      updateTurnStatus();

      // If AI mode and it's O's turn, schedule AI move
      if (State.vsAI && State.current === 'O') {
        triggerAIMove();
      }
    }
  };

  const handleWin = ({ winner, line }) => {
    State.over    = true;
    State.winLine = line;
    State.scores[winner]++;

    Board.lock();
    Board.showWinLine(line);
    Board.updateScores(State.scores);
    Board.bumpScore(winner);

    const label = (State.vsAI && winner === 'O') ? 'Computer' : `Player ${winner}`;
    Board.setStatus(`${label} wins!`, 'win');
    AudioEngine.win();
  };

  const handleDraw = () => {
    State.over = true;
    Board.lock();
    Board.setStatus('Draw — no winners!', 'draw');
    AudioEngine.draw();
  };

  const updateTurnStatus = () => {
    const isAITurn = State.vsAI && State.current === 'O';
    const label = isAITurn ? 'Computer' : `Player ${State.current}`;
    Board.setStatus(`${label}'s turn`, State.current.toLowerCase());
  };

  /**
   * Small delay so the AI move feels deliberate, not instant.
   */
  const triggerAIMove = () => {
    Board.lock();
    Board.setStatus("Computer is thinking...", 'o');
    Board.showAIThinking();

    setTimeout(() => {
      Board.removeAIThinking();
      Board.unlock();
      const idx = AI.bestMove([...State.board]);
      AudioEngine.aiMove();
      makeMove(idx);
    }, 420);
  };

  const restart = () => {
    State.reset();
    Board.reset();
    Board.updateScores(State.scores);
    updateTurnStatus();
  };

  const toggleMode = () => {
    State.vsAI = !State.vsAI;
    Board.syncModeButton(State.vsAI);
    restart();
  };

  /**
   * Wire up all event listeners.
   */
  const init = () => {
    // Cell clicks
    Board.cells.forEach((cell) => {
      cell.addEventListener('click', () => {
        if (State.vsAI && State.current === 'O') return; // ignore clicks during AI turn
        makeMove(+cell.dataset.index);
      });

      // Keyboard accessibility — Enter / Space to place
      cell.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (State.vsAI && State.current === 'O') return;
          makeMove(+cell.dataset.index);
        }
      });
    });

    document.getElementById('btn-restart').addEventListener('click', restart);
    document.getElementById('btn-mode').addEventListener('click', toggleMode);

    // Init display
    Board.updateScores(State.scores);
    Board.syncModeButton(State.vsAI);
    updateTurnStatus();
  };

  return { init };
})();


/* ─── Kick it off ─── */
document.addEventListener('DOMContentLoaded', Game.init);