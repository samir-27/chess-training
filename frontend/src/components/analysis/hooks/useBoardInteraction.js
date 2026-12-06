import { useState, useCallback } from 'react';
import { soundManager } from '../../../services/audioService.js';
import { playVariationMove } from '../../../services/analysisVariation.js';

export function useBoardInteraction({
  chess,
  engineEnabled,
  isAnalyzing = false,
  soundEnabled,
  updateVariation,
  setFrozenLine
}) {
  const [selectedSquare, setSelectedSquare] = useState(null);
  const [optionSquares, setOptionSquares] = useState({});

  const playSoundEffect = useCallback((move) => {
    if (!soundEnabled) return;
    if (chess.isCheckmate()) soundManager.victory();
    else if (chess.isCheck()) soundManager.check();
    else if (move.captured) soundManager.capture();
    else soundManager.move();
  }, [soundEnabled, chess]);

  const makeMove = useCallback((sourceSquare, targetSquare) => {
    if (!engineEnabled || isAnalyzing || chess.isGameOver()) return false;
    try {
      const legal = chess.moves({ square: sourceSquare, verbose: true })
        .find((m) => m.to === targetSquare);
      if (!legal) {
        if (soundEnabled) soundManager.illegal();
        return false;
      }
      const moveInput = {
        from: sourceSquare,
        to: targetSquare,
        ...(legal.promotion ? { promotion: legal.promotion } : {})
      };
      let applied = false;
      if (setFrozenLine) setFrozenLine(null);
      updateVariation((current) => {
        const next = playVariationMove(current, moveInput);
        if (!next) return current;
        applied = true;
        return next;
      });
      if (!applied) return false;
      playSoundEffect(legal);
      setSelectedSquare(null);
      setOptionSquares({});
      return true;
    } catch {
      return false;
    }
  }, [chess, engineEnabled, isAnalyzing, soundEnabled, updateVariation, playSoundEffect, setFrozenLine]);

  const showLegalMovesForSquare = useCallback((square) => {
    try {
      const legalMoves = chess.moves({ square, verbose: true });
      if (!legalMoves || legalMoves.length === 0) {
        setSelectedSquare(null);
        setOptionSquares({});
        return;
      }

      setSelectedSquare(square);

      const highlights = {
        [square]: {
          backgroundColor: 'rgba(245, 158, 11, 0.45)',
          boxShadow: 'inset 0 0 0 2px #F59E0B'
        }
      };

      legalMoves.forEach((m) => {
        const isCapture = Boolean(m.captured) || (m.flags && (m.flags.includes('c') || m.flags.includes('e')));
        highlights[m.to] = {
          background: isCapture
            ? 'radial-gradient(circle, rgba(239, 68, 68, 0.5) 25%, transparent 26%)'
            : 'radial-gradient(circle, rgba(245, 158, 11, 0.6) 22%, transparent 23%)',
          borderRadius: '50%'
        };
      });

      setOptionSquares(highlights);
    } catch {
      setSelectedSquare(null);
      setOptionSquares({});
    }
  }, [chess]);

  const onSquareClick = useCallback((square) => {
    if (!engineEnabled || isAnalyzing || chess.isGameOver()) return;

    const currentTurn = chess.turn();
    const pieceOnSquare = chess.get(square);

    if (selectedSquare) {
      if (selectedSquare === square) {
        setSelectedSquare(null);
        setOptionSquares({});
        return;
      }

      if (pieceOnSquare && pieceOnSquare.color === currentTurn) {
        showLegalMovesForSquare(square);
        return;
      }

      makeMove(selectedSquare, square);
      setSelectedSquare(null);
      setOptionSquares({});
      return;
    }

    if (pieceOnSquare && pieceOnSquare.color === currentTurn) {
      showLegalMovesForSquare(square);
    }
  }, [engineEnabled, isAnalyzing, chess, selectedSquare, showLegalMovesForSquare, makeMove]);

  const onSquareRightClick = useCallback(() => {
    setSelectedSquare(null);
    setOptionSquares({});
  }, []);

  const onPieceDrop = useCallback((sourceSquare, targetSquare) => {
    if (!engineEnabled || isAnalyzing || chess.isGameOver()) return false;
    setSelectedSquare(null);
    setOptionSquares({});
    return makeMove(sourceSquare, targetSquare);
  }, [engineEnabled, isAnalyzing, chess, makeMove]);

  const isDraggablePiece = useCallback(({ piece }) => {
    if (!engineEnabled || isAnalyzing || chess.isGameOver()) return false;
    return piece && piece[0] === chess.turn();
  }, [engineEnabled, isAnalyzing, chess]);

  const clearSelection = useCallback(() => {
    setSelectedSquare(null);
    setOptionSquares({});
  }, []);

  return {
    selectedSquare,
    optionSquares,
    onSquareClick,
    onSquareRightClick,
    onPieceDrop,
    isDraggablePiece,
    clearSelection
  };
}
