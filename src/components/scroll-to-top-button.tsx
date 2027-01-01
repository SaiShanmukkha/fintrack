'use client';

import { useEffect, useRef, useState } from 'react';
import { DashboardIcon } from './dashboard-icon';

const SCROLL_SHOW_THRESHOLD = 280;
const PROXIMITY_RIGHT_PX = 210;
const PROXIMITY_BOTTOM_PX = 190;

export function ScrollToTopButton() {
  const [visible, setVisible] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const hoveredRef = useRef(false);
  const focusedRef = useRef(false);

  useEffect(() => {
    let scrollRaf = 0;
    let moveRaf = 0;

    function checkScroll() {
      scrollRaf = 0;
      const shouldShow = window.scrollY > SCROLL_SHOW_THRESHOLD;
      setVisible(shouldShow);
      if (!shouldShow) {
        setExpanded(false);
      }
    }

    function onScroll() {
      if (!scrollRaf) {
        scrollRaf = window.requestAnimationFrame(checkScroll);
      }
    }

    function onMouseMove(event: MouseEvent) {
      if (moveRaf) return;
      const clientX = event.clientX;
      const clientY = event.clientY;
      moveRaf = window.requestAnimationFrame(() => {
        moveRaf = 0;
        const nearRight = window.innerWidth - clientX <= PROXIMITY_RIGHT_PX;
        const nearBottom = window.innerHeight - clientY <= PROXIMITY_BOTTOM_PX;
        setExpanded(nearRight && nearBottom ? true : hoveredRef.current || focusedRef.current);
      });
    }

    function onMouseLeaveWindow() {
      if (!hoveredRef.current && !focusedRef.current) {
        setExpanded(false);
      }
    }

    checkScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('mousemove', onMouseMove, { passive: true });
    document.addEventListener('mouseleave', onMouseLeaveWindow);

    return () => {
      if (scrollRaf) window.cancelAnimationFrame(scrollRaf);
      if (moveRaf) window.cancelAnimationFrame(moveRaf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseleave', onMouseLeaveWindow);
    };
  }, []);

  function scrollToTop() {
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: prefersReduced ? 'auto' : 'smooth' });
  }

  return (
    <button
      type="button"
      className={`scroll-top-btn ${visible ? 'is-visible' : ''} ${expanded ? 'is-expanded' : ''}`}
      onClick={scrollToTop}
      onMouseEnter={() => {
        hoveredRef.current = true;
        setExpanded(true);
      }}
      onMouseLeave={() => {
        hoveredRef.current = false;
        setExpanded(focusedRef.current);
      }}
      onFocus={() => {
        focusedRef.current = true;
        setExpanded(true);
      }}
      onBlur={() => {
        focusedRef.current = false;
        setExpanded(hoveredRef.current);
      }}
      aria-label="Scroll to top"
      title="Scroll to top"
      tabIndex={visible ? 0 : -1}
    >
      <span className="scroll-top-handle" aria-hidden="true" />
      <span className="scroll-top-icon" aria-hidden="true">
        <DashboardIcon name="arrow-up" size={16} />
      </span>
      <span className="scroll-top-label">Top</span>
    </button>
  );
}
