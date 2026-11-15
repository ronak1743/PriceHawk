import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { getProductHistory, updateAlertSettings } from '../services/api';
import './PriceHistoryChart.css';

/**
 * Formats ISO timestamp to compact Date & Time for X-axis ticks (e.g. "Nov 15, 10:25")
 */
function formatDateTime(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  const month = d.toLocaleDateString('en-IN', { month: 'short' });
  const day = d.getDate();
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${month} ${day}, ${hours}:${minutes}`;
}

/**
 * Formats ISO timestamp to full readable string for interactive tooltip
 */
function formatFullDateTime(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

/**
 * Price Transition & Plateau Optimization:
 * As requested by the user:
 * "suppose on date 2nov some having price let 200 on 5am to 2pm and after that from 2pm to 12pm it will 300
 * then instead of all 1 hour dots make only 2 dots one for 5am and other for 2 pm .... do for all so graph become more visible"
 *
 * For consecutive hourly checks that have the identical price, we consolidate them into:
 * 1. The transition start dot (when the price changed or was first logged, e.g. 5:00 AM at ₹200, 2:00 PM at ₹300).
 * 2. If the price plateau continues to the latest recorded check, we also include the latest check so the timeline
 *    extends to the present moment.
 * This completely eliminates visual clutter of redundant 1-hour identical dots across all dates!
 */
function optimizeHistory(rawHistory, activePlatform, defaultPrice) {
  const filtered = (rawHistory || []).filter(
    (h) => !h.platform || h.platform === activePlatform
  );

  if (filtered.length === 0) {
    return [
      {
        id: 'initial',
        price: Number(defaultPrice || 0),
        recordedAt: new Date().toISOString(),
        inStock: true,
        platform: activePlatform,
        isTransition: true,
        spanCount: 1,
      },
    ];
  }

  // Sort chronologically ascending
  const sorted = [...filtered].sort(
    (a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime()
  );

  if (sorted.length === 1) {
    return [
      {
        ...sorted[0],
        price: Number(sorted[0].price),
        isTransition: true,
        spanCount: 1,
      },
    ];
  }

  const result = [];
  let currentGroup = [sorted[0]];

  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    const prevPrice = Number(prev.price);
    const currPrice = Number(curr.price);

    if (currPrice === prevPrice) {
      currentGroup.push(curr);
    } else {
      // Price changed from prevPrice to currPrice!
      // Add the start of this plateau as a transition point
      const startPt = currentGroup[0];
      const endPt = currentGroup[currentGroup.length - 1];
      result.push({
        ...startPt,
        price: Number(startPt.price),
        isTransition: true,
        spanCount: currentGroup.length,
        durationEnd: endPt.recordedAt,
      });

      // Start new group for currPrice
      currentGroup = [curr];
    }
  }

  // Finalize the last plateau
  if (currentGroup.length > 0) {
    const startPt = currentGroup[0];
    const endPt = currentGroup[currentGroup.length - 1];

    result.push({
      ...startPt,
      price: Number(startPt.price),
      isTransition: true,
      spanCount: currentGroup.length,
      durationEnd: endPt.recordedAt,
    });

    // If the latest group has multiple checks reaching up to the present moment,
    // also include the latest check point so the line extends to the current time!
    if (currentGroup.length > 1) {
      result.push({
        ...endPt,
        price: Number(endPt.price),
        isLatest: true,
        spanCount: currentGroup.length,
      });
    }
  }

  return result;
}

export default function PriceHistoryChart({ token, product, onTargetPriceUpdated, refreshTrigger }) {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [targetInput, setTargetInput] = useState(product.targetPrice != null ? product.targetPrice : '');
  const [notifyAnyDrop, setNotifyAnyDrop] = useState(product.notifyOnAnyDrop ?? true);
  const [savingTarget, setSavingTarget] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [error, setError] = useState(null);

  // Zoom & Pan interactive state (2D Zoom: X-axis time & Y-axis price)
  const [zoom, setZoom] = useState(1);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const chartWrapperRef = useRef(null);

  // Interactive Hover Tooltip State
  const [hoveredPoint, setHoveredPoint] = useState(null);
  const [hoveredIndex, setHoveredIndex] = useState(null);
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 });

  // Sync state if product prop updates (e.g., target price set or removed)
  useEffect(() => {
    setTargetInput(product.targetPrice != null ? product.targetPrice : '');
    setNotifyAnyDrop(product.notifyOnAnyDrop ?? true);
  }, [product.targetPrice, product.notifyOnAnyDrop]);

  const fetchHistory = useCallback(() => {
    let isMounted = true;
    setLoading(true);
    getProductHistory(token, product.id)
      .then((data) => {
        if (isMounted) {
          setHistory(data || []);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (isMounted) {
          setError(err.message || 'Could not load price history');
          setLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [token, product.id]);

  useEffect(() => {
    return fetchHistory();
  }, [fetchHistory, product.updatedAt, refreshTrigger]);

  const handleSaveAlertSettings = async (e) => {
    if (e) e.preventDefault();
    let val = targetInput === '' ? null : parseFloat(targetInput);
    if (val !== null && (isNaN(val) || val < 0)) {
      setError('Please enter a valid target price or leave blank');
      return;
    }

    setSavingTarget(true);
    setError(null);
    try {
      const updated = await updateAlertSettings(token, product.id, {
        targetPrice: val,
        notifyOnAnyDrop: val === null ? true : notifyAnyDrop,
      });
      if (val === null) {
        setNotifyAnyDrop(true);
      }
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2500);
      if (onTargetPriceUpdated) {
        onTargetPriceUpdated(updated);
      }
    } catch (err) {
      setError(err.message || 'Failed to update alert settings');
    } finally {
      setSavingTarget(false);
    }
  };

  const handleRemoveTargetPrice = async () => {
    setSavingTarget(true);
    setError(null);
    try {
      const updated = await updateAlertSettings(token, product.id, {
        targetPrice: null,
        notifyOnAnyDrop: true,
      });
      setTargetInput('');
      setNotifyAnyDrop(true);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2500);
      if (onTargetPriceUpdated) {
        onTargetPriceUpdated(updated);
      }
    } catch (err) {
      setError(err.message || 'Failed to remove target price');
    } finally {
      setSavingTarget(false);
    }
  };

  // Unique platforms tracked for this product
  const availablePlatforms = useMemo(() => {
    return Array.from(
      new Set((product.sources || []).map((s) => s.platform).filter(Boolean))
    );
  }, [product.sources]);

  const [selectedPlatform, setSelectedPlatform] = useState(() => {
    return product.sources?.[0]?.platform || 'AMAZON';
  });

  const activePlatform = availablePlatforms.includes(selectedPlatform)
    ? selectedPlatform
    : (product.sources?.[0]?.platform || 'AMAZON');

  const activeSource = product.sources?.find((s) => s.platform === activePlatform) || product.sources?.[0] || {};

  // Build optimized points using past-day same-price consolidation
  const optimizedData = useMemo(() => {
    return optimizeHistory(history, activePlatform, activeSource.currentPrice);
  }, [history, activePlatform, activeSource.currentPrice]);

  const points = useMemo(() => {
    return optimizedData.map((h, idx) => {
      const prev = idx > 0 ? optimizedData[idx - 1] : null;
      let diff = null;
      let diffPct = null;
      if (prev && Number(prev.price) > 0) {
        const pDiff = Number(h.price) - Number(prev.price);
        diff = pDiff;
        diffPct = Number(((pDiff / Number(prev.price)) * 100).toFixed(1));
      }
      return {
        ...h,
        idx,
        price: Number(h.price),
        diff,
        diffPct,
        recordedAt: h.recordedAt,
        dateFormatted: formatDateTime(h.recordedAt),
        fullDateFormatted: formatFullDateTime(h.recordedAt),
        durationEndFormatted: h.durationEnd ? formatFullDateTime(h.durationEnd) : null,
      };
    });
  }, [optimizedData]);

  const prices = useMemo(() => points.map((p) => p.price), [points]);
  const minPrice = prices.length > 0 ? Math.min(...prices) : 0;
  const maxPrice = prices.length > 0 ? Math.max(...prices) : 0;
  const currentPrice = prices.length > 0 ? prices[prices.length - 1] : 0;

  // SVG dimensions & coordinate constants
  const svgWidth = 540;
  const svgHeight = 250;
  const padLeft = 62;    // Space for price Y-axis labels with ₹ symbol
  const padRight = 20;
  const padTop = 22;
  const padBottom = 42;  // Space for Date & Time X-axis labels

  const plotWidth = svgWidth - padLeft - padRight;
  const plotHeight = svgHeight - padTop - padBottom;

  // Add 8% vertical breathing room so min/max points don't clip against axes
  const priceSpan = maxPrice - minPrice;
  const yMargin = priceSpan === 0 ? (minPrice > 0 ? minPrice * 0.1 : 10) : priceSpan * 0.12;
  const yMin = Math.max(0, minPrice - yMargin);
  const yMax = maxPrice + yMargin;
  const yRange = yMax - yMin || 1;

  // Clamping pan bounds along horizontal X-axis (time) and vertical Y-axis (price)
  const clampPanX = useCallback((val, currentZoom) => {
    const limit = Math.max(0, ((currentZoom - 1) * plotWidth) / 2 + 30);
    return Math.max(-limit, Math.min(limit, val));
  }, [plotWidth]);

  const clampPanY = useCallback((val, currentZoom) => {
    const limit = Math.max(0, ((currentZoom - 1) * plotHeight) / 2 + 25);
    return Math.max(-limit, Math.min(limit, val));
  }, [plotHeight]);

  // Center of transformation (X and Y)
  const cx = padLeft + plotWidth / 2;
  const cy = padTop + plotHeight / 2;

  // Base coordinates mapping
  const getBaseX = useCallback((idx) => {
    if (points.length <= 1) return padLeft + plotWidth / 2;
    return padLeft + (idx / (points.length - 1)) * plotWidth;
  }, [points.length, padLeft, plotWidth]);

  const getBaseY = useCallback((price) => {
    return padTop + plotHeight - ((price - yMin) / yRange) * plotHeight;
  }, [padTop, plotHeight, yMin, yRange]);

  // 2D Transformed coordinates (zooms BOTH X-axis time & Y-axis price levels):
  const getTransformedX = useCallback((baseX) => {
    return cx + (baseX - cx) * zoom + panX;
  }, [cx, zoom, panX]);

  const getTransformedY = useCallback((baseY) => {
    return cy + (baseY - cy) * zoom + panY;
  }, [cy, zoom, panY]);

  // Calculate transformed points for polyline and area
  const transformedPoints = useMemo(() => {
    return points.map((p) => {
      const bx = getBaseX(p.idx);
      const by = getBaseY(p.price);
      const tx = getTransformedX(bx);
      const ty = getTransformedY(by);
      return {
        ...p,
        baseX: bx,
        baseY: by,
        tx,
        ty,
      };
    });
  }, [points, getBaseX, getBaseY, getTransformedX, getTransformedY]);

  // SVG polyline and area path coordinates
  const polylinePoints = useMemo(() => {
    return transformedPoints.map((p) => `${p.tx.toFixed(1)},${p.ty.toFixed(1)}`).join(' ');
  }, [transformedPoints]);

  const areaPoints = useMemo(() => {
    if (transformedPoints.length <= 1) return '';
    const first = transformedPoints[0];
    const last = transformedPoints[transformedPoints.length - 1];
    const bottomY = padTop + plotHeight;
    return `${first.tx.toFixed(1)},${bottomY} ${polylinePoints} ${last.tx.toFixed(1)},${bottomY}`;
  }, [transformedPoints, polylinePoints, padTop, plotHeight]);

  // Target price horizontal line
  const targetY = useMemo(() => {
    if (!product.targetPrice) return null;
    const baseTargetY = getBaseY(Number(product.targetPrice));
    const transTargetY = getTransformedY(baseTargetY);
    return transTargetY;
  }, [product.targetPrice, getBaseY, getTransformedY]);

  // Platform specific color palette
  const theme = activePlatform === 'FLIPKART'
    ? { line: '#3b82f6', dot: '#60a5fa', grad: '#3b82f6' }
    : activePlatform === 'AMAZON'
    ? { line: '#f59e0b', dot: '#fbbf24', grad: '#f59e0b' }
    : { line: '#6366f1', dot: '#818cf8', grad: '#818cf8' };

  // Generate 5 Y-Axis Ticks dynamically reflecting the current 2D zoom & pan Y level
  const yTicks = useMemo(() => {
    const ticks = [];
    const count = 4;
    for (let i = 0; i <= count; i++) {
      const frac = i / count;
      const screenY = padTop + plotHeight - frac * plotHeight;
      // Calculate the exact price at this screen Y position in the zoomed view:
      const baseY = cy + (screenY - cy - panY) / zoom;
      const priceFrac = (padTop + plotHeight - baseY) / plotHeight;
      const priceVal = yMin + priceFrac * yRange;

      ticks.push({
        val: Math.round(priceVal),
        y: screenY,
      });
    }
    return ticks;
  }, [yMin, yRange, padTop, plotHeight, cy, zoom, panY]);

  // Generate Smart X-Axis Ticks (Date & Time) from visible points
  const xTicks = useMemo(() => {
    if (transformedPoints.length === 0) return [];

    // Find points currently within or near the visible plot range
    const visible = transformedPoints.filter(
      (p) => p.tx >= padLeft - 20 && p.tx <= padLeft + plotWidth + 20
    );

    if (visible.length === 0) return [];
    if (visible.length <= 4) return visible;

    // Pick 3 to 5 evenly spaced ticks across the visible points
    const step = (visible.length - 1) / Math.min(4, visible.length - 1);
    const selected = [];
    for (let i = 0; i <= Math.min(4, visible.length - 1); i++) {
      const targetIdx = Math.round(i * step);
      const pt = visible[targetIdx];
      if (pt && !selected.some((s) => Math.abs(s.tx - pt.tx) < 70)) {
        selected.push(pt);
      }
    }
    return selected;
  }, [transformedPoints, padLeft, plotWidth]);

  // Interactive Zoom Handlers for [+] and [−] toolbar buttons
  const handleZoomIn = () => {
    setZoom((prev) => {
      const next = Math.min(5, Number((prev * 1.3).toFixed(2)));
      setPanX((px) => clampPanX(px, next));
      setPanY((py) => clampPanY(py, next));
      return next;
    });
  };

  const handleZoomOut = () => {
    setZoom((prev) => {
      const next = Math.max(1, Number((prev / 1.3).toFixed(2)));
      if (next === 1) {
        setPanX(0);
        setPanY(0);
      } else {
        setPanX((px) => clampPanX(px, next));
        setPanY((py) => clampPanY(py, next));
      }
      return next;
    });
  };

  const handleResetZoom = () => {
    setZoom(1);
    setPanX(0);
    setPanY(0);
    setHoveredPoint(null);
  };

  // 2-Finger Trackpad Zoom (macOS & Windows) + Normal Page Scroll:
  // - 2-finger pinch (ctrlKey/gesture) or 2-finger movement over graph zooms both X & Y axes like a photo.
  // - When at 100% zoom and scrolling down, normal page scroll is preserved.
  // - When zoomed in, dragging or 2-finger horizontal swipe navigates time smoothly.
  useEffect(() => {
    const el = chartWrapperRef.current;
    if (!el) return;

    let initialGestureZoom = 1;

    // Native macOS Safari / WebKit trackpad pinch gesture handlers
    const onGestureStart = (e) => {
      e.preventDefault();
      initialGestureZoom = zoom;
    };

    const onGestureChange = (e) => {
      e.preventDefault();
      if (e.scale != null) {
        const next = Math.max(1, Math.min(5, Number((initialGestureZoom * e.scale).toFixed(2))));
        setZoom(next);
        if (next === 1) {
          setPanX(0);
          setPanY(0);
        } else {
          setPanX((px) => clampPanX(px, next));
          setPanY((py) => clampPanY(py, next));
        }
      }
    };

    const onGestureEnd = (e) => {
      e.preventDefault();
    };

    // Wheel listener for 2-finger trackpad zoom and pinch
    const onWheel = (e) => {
      // 1. Pinch-to-zoom on trackpad (macOS Chrome sends wheel with ctrlKey or metaKey)
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const zoomDelta = -e.deltaY * 0.015;
        setZoom((prev) => {
          const next = Math.max(1, Math.min(5, Number((prev + zoomDelta).toFixed(2))));
          if (next === 1) {
            setPanX(0);
            setPanY(0);
          } else {
            setPanX((px) => clampPanX(px, next));
            setPanY((py) => clampPanY(py, next));
          }
          return next;
        });
        return;
      }

      // 2. Horizontal 2-finger swipe on trackpad (pans time left/right when zoomed)
      if (zoom > 1 && Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        e.preventDefault();
        setPanX((px) => clampPanX(px - e.deltaX, zoom));
        return;
      }

      // 3. 2-Finger trackpad vertical movement over chart:
      // If at 100% zoom and scrolling down, allow popup page to scroll down naturally
      if (zoom === 1 && e.deltaY > 0) {
        return;
      }

      // Otherwise, 2 fingers over the chart smoothly zooms in and out
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.08 : 0.92;
      setZoom((prev) => {
        const next = Math.max(1, Math.min(5, Number((prev * factor).toFixed(2))));
        if (next === 1) {
          setPanX(0);
          setPanY(0);
        } else {
          setPanX((px) => clampPanX(px, next));
          setPanY((py) => clampPanY(py, next));
        }
        return next;
      });
    };

    el.addEventListener('gesturestart', onGestureStart, { passive: false });
    el.addEventListener('gesturechange', onGestureChange, { passive: false });
    el.addEventListener('gestureend', onGestureEnd, { passive: false });
    el.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      el.removeEventListener('gesturestart', onGestureStart);
      el.removeEventListener('gesturechange', onGestureChange);
      el.removeEventListener('gestureend', onGestureEnd);
      el.removeEventListener('wheel', onWheel);
    };
  }, [zoom, clampPanX, clampPanY]);

  // Touch gesture handlers for mobile / touchscreen pinch zoom and pan
  const touchStartRef = useRef({ dist: null, zoom: 1, x: 0, y: 0, panX: 0, panY: 0 });

  const handleTouchStart = (e) => {
    if (e.touches.length === 2) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      touchStartRef.current.dist = dist;
      touchStartRef.current.zoom = zoom;
    } else if (e.touches.length === 1 && zoom > 1) {
      touchStartRef.current.x = e.touches[0].clientX;
      touchStartRef.current.y = e.touches[0].clientY;
      touchStartRef.current.panX = panX;
      touchStartRef.current.panY = panY;
    }
  };

  const handleTouchMove = (e) => {
    if (e.touches.length === 2 && touchStartRef.current.dist) {
      e.preventDefault();
      const currentDist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      const factor = currentDist / touchStartRef.current.dist;
      const nextZoom = Math.max(1, Math.min(5, Number((touchStartRef.current.zoom * factor).toFixed(2))));
      setZoom(nextZoom);
      if (nextZoom === 1) {
        setPanX(0);
        setPanY(0);
      } else {
        setPanX((px) => clampPanX(px, nextZoom));
        setPanY((py) => clampPanY(py, nextZoom));
      }
    } else if (e.touches.length === 1 && zoom > 1 && touchStartRef.current.x) {
      const dx = e.touches[0].clientX - touchStartRef.current.x;
      const dy = e.touches[0].clientY - touchStartRef.current.y;
      setPanX(clampPanX(touchStartRef.current.panX + dx, zoom));
      setPanY(clampPanY(touchStartRef.current.panY + dy * 0.8, zoom));
    }
  };

  const handleTouchEnd = () => {
    touchStartRef.current.dist = null;
    touchStartRef.current.x = 0;
    touchStartRef.current.y = 0;
  };

  // Mouse Drag Handler: Smoothly pans time (X) and price (Y) when zoomed in
  const handleMouseDown = (e) => {
    if (e.button !== 0 || zoom <= 1) return; // Drag to pan only when zoomed in
    setIsDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX,
      panY,
    };
  };

  const handleMouseMove = (e) => {
    if (isDragging) {
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      setPanX(clampPanX(dragStartRef.current.panX + dx, zoom));
      // Smooth vertical panning with 0.8 damping to maintain stability
      setPanY(clampPanY(dragStartRef.current.panY + dy * 0.8, zoom));
    }

    // Check hover near points for tooltip
    if (chartWrapperRef.current) {
      const rect = chartWrapperRef.current.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;

      // Scale to SVG viewBox dimensions
      const scaleX = svgWidth / rect.width;
      const scaleY = svgHeight / rect.height;
      const svgMouseX = mouseX * scaleX;
      const svgMouseY = mouseY * scaleY;

      // Find nearest transformed point within hit radius
      let nearest = null;
      let minDistance = 25; // Hit radius in SVG coordinates
      for (let i = 0; i < transformedPoints.length; i++) {
        const pt = transformedPoints[i];
        // Must be within visible plot area
        if (pt.tx >= padLeft && pt.tx <= padLeft + plotWidth) {
          const dist = Math.hypot(pt.tx - svgMouseX, pt.ty - svgMouseY);
          if (dist < minDistance) {
            minDistance = dist;
            nearest = pt;
          }
        }
      }

      if (nearest) {
        setHoveredPoint(nearest);
        setHoveredIndex(nearest.idx);
        setTooltipPos({
          x: Math.min(rect.width - 170, Math.max(10, (nearest.tx / svgWidth) * rect.width)),
          y: Math.max(10, (nearest.ty / svgHeight) * rect.height - 75),
        });
      } else if (!isDragging) {
        setHoveredPoint(null);
        setHoveredIndex(null);
      }
    }
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  const handleMouseLeave = () => {
    setIsDragging(false);
    setHoveredPoint(null);
    setHoveredIndex(null);
  };

  return (
    <div className="history-chart-card">
      {/* Platform Graph Tabs & Refresh Button */}
      <div className="chart-header-row">
        {availablePlatforms.length > 1 ? (
          <div className="chart-platform-tabs" role="tablist">
            {availablePlatforms.map((plat) => {
              const platSource = product.sources?.find((s) => s.platform === plat);
              const isActive = activePlatform === plat;
              return (
                <button
                  key={plat}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`chart-plat-tab ${plat.toLowerCase()} ${isActive ? 'active' : ''}`}
                  onClick={() => {
                    setSelectedPlatform(plat);
                    handleResetZoom();
                  }}
                >
                  <span className="plat-tab-dot">●</span>
                  <span className="plat-tab-name">{plat}</span>
                  {platSource?.currentPrice && (
                    <span className="plat-tab-price">
                      ₹{Number(platSource.currentPrice).toLocaleString('en-IN')}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="chart-single-title">
            <span>Price Trend ({activePlatform})</span>
          </div>
        )}

        <div className="chart-header-actions">
          {/* Zoom & Pan Control Toolbar */}
          <div className="chart-zoom-controls">
            <button
              type="button"
              className="zoom-btn"
              onClick={handleZoomOut}
              disabled={zoom <= 1}
              title="Zoom out"
              aria-label="Zoom out"
            >
              −
            </button>
            <span className="zoom-badge" title="Current zoom level">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              className="zoom-btn"
              onClick={handleZoomIn}
              disabled={zoom >= 5}
              title="Zoom in"
              aria-label="Zoom in"
            >
              +
            </button>
            {(zoom > 1 || panX !== 0 || panY !== 0) && (
              <button
                type="button"
                className="zoom-btn reset-btn"
                onClick={handleResetZoom}
                title="Reset zoom & position"
                aria-label="Reset zoom and position"
              >
                ⟲ Reset
              </button>
            )}
          </div>

          <button
            type="button"
            className={`chart-reload-btn ${loading ? 'spinning' : ''}`}
            onClick={fetchHistory}
            disabled={loading}
            title="Reload price graph"
            aria-label="Reload price history"
          >
            {loading ? (
              <span className="btn-spinner small primary" aria-hidden="true"></span>
            ) : (
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67" />
              </svg>
            )}
          </button>
        </div>
      </div>

      {/* Analytics stats row for active platform */}
      <div className="chart-stats-grid">
        <div className="stat-pill">
          <span className="stat-label">All-Time Low</span>
          <span className="stat-value low">₹{minPrice ? minPrice.toLocaleString('en-IN') : '—'}</span>
        </div>
        <div className="stat-pill">
          <span className="stat-label">Current ({activePlatform})</span>
          <span className="stat-value">₹{currentPrice ? currentPrice.toLocaleString('en-IN') : '—'}</span>
        </div>
        <div className="stat-pill">
          <span className="stat-label">All-Time High</span>
          <span className="stat-value high">₹{maxPrice ? maxPrice.toLocaleString('en-IN') : '—'}</span>
        </div>
      </div>

      {/* Interactive Navigation Hint */}
      <div className="chart-interactive-hint">
        <span className="hint-icon">👌</span>
        <span>2-Finger trackpad or [+][−] to zoom X & Y · Drag to move · Reset to restore</span>
      </div>

      {/* Interactive SVG Chart Container */}
      <div
        className={`chart-wrapper ${isDragging ? 'grabbing' : zoom > 1 ? 'pannable' : ''}`}
        ref={chartWrapperRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseLeave}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        {loading ? (
          <div className="chart-loading">
            <span className="mini-spinner"></span>
            <span>Loading price history...</span>
          </div>
        ) : points.length > 1 ? (
          <>
            <svg
              className="price-svg"
              viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              preserveAspectRatio="xMidYMid meet"
            >
              <defs>
                {/* Gradient for area fill */}
                <linearGradient id={`grad-${product.id}-${activePlatform}`} x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor={theme.grad} stopOpacity="0.4" />
                  <stop offset="100%" stopColor={theme.grad} stopOpacity="0.0" />
                </linearGradient>

                {/* Plot Area Clipping Rect: Prevents line & dots from spilling onto axes when zoomed/panned */}
                <clipPath id={`chart-plot-clip-${product.id}`}>
                  <rect x={padLeft} y={padTop} width={plotWidth} height={plotHeight} />
                </clipPath>
              </defs>

              {/* Stationary Horizontal Gridlines & Price Y-Axis Labels */}
              {yTicks.map((tick, i) => (
                <g key={`ytick-${i}`} className="y-axis-group">
                  <line
                    x1={padLeft}
                    y1={tick.y}
                    x2={padLeft + plotWidth}
                    y2={tick.y}
                    stroke="rgba(255, 255, 255, 0.07)"
                    strokeDasharray={i === 0 || i === yTicks.length - 1 ? 'none' : '3 3'}
                  />
                  {/* Price on Y-Axis */}
                  <text
                    x={padLeft - 7}
                    y={tick.y + 3.5}
                    textAnchor="end"
                    className="axis-label y-axis-label"
                  >
                    ₹{tick.val.toLocaleString('en-IN')}
                  </text>
                </g>
              ))}

              {/* Y-Axis Vertical Line */}
              <line
                x1={padLeft}
                y1={padTop}
                x2={padLeft}
                y2={padTop + plotHeight}
                stroke="rgba(255, 255, 255, 0.18)"
                strokeWidth="1.2"
              />

              {/* Y-Axis Label Heading */}
              <text
                x={padLeft - 6}
                y={padTop - 8}
                textAnchor="end"
                className="axis-title-label"
              >
                PRICE (₹)
              </text>

              {/* Clipped Plot Area (Trend line, Shaded area, Dots, Target line) */}
              <g clipPath={`url(#chart-plot-clip-${product.id})`}>
                {/* Target price dashed line */}
                {targetY !== null && targetY >= padTop && targetY <= padTop + plotHeight && (
                  <g className="target-price-line-group">
                    <line
                      x1={padLeft}
                      y1={targetY}
                      x2={padLeft + plotWidth}
                      y2={targetY}
                      stroke="#10b981"
                      strokeWidth="1.4"
                      strokeDasharray="4 3"
                    />
                    <text
                      x={padLeft + 6}
                      y={targetY - 4}
                      fill="#34d399"
                      fontSize="9"
                      fontWeight="bold"
                    >
                      Target: ₹{Number(product.targetPrice).toLocaleString('en-IN')}
                    </text>
                  </g>
                )}

                {/* Shaded area */}
                {areaPoints && (
                  <polygon
                    points={areaPoints}
                    fill={`url(#grad-${product.id}-${activePlatform})`}
                  />
                )}

                {/* Price trend line */}
                <polyline
                  points={polylinePoints}
                  fill="none"
                  stroke={theme.line}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                {/* Interactive Data circles */}
                {transformedPoints.map((p) => {
                  const isHovered = hoveredIndex === p.idx;
                  const isVisible = p.tx >= padLeft - 5 && p.tx <= padLeft + plotWidth + 5;
                  if (!isVisible) return null;

                  return (
                    <g key={p.idx} className={`chart-point ${isHovered ? 'hovered' : ''}`}>
                      {/* Halo ring on hover */}
                      {isHovered && (
                        <circle
                          cx={p.tx}
                          cy={p.ty}
                          r="7"
                          fill="none"
                          stroke={theme.dot}
                          strokeWidth="2"
                          strokeOpacity="0.6"
                        />
                      )}
                      <circle
                        cx={p.tx}
                        cy={p.ty}
                        r={isHovered ? '5' : p.isTransition ? '4' : '3'}
                        fill={isHovered ? '#34d399' : theme.dot}
                        stroke="#0f172a"
                        strokeWidth="1.5"
                      />
                    </g>
                  );
                })}
              </g>

              {/* X-Axis Horizontal Line */}
              <line
                x1={padLeft}
                y1={padTop + plotHeight}
                x2={padLeft + plotWidth}
                y2={padTop + plotHeight}
                stroke="rgba(255, 255, 255, 0.18)"
                strokeWidth="1.2"
              />

              {/* Date & Time on X-Axis Ticks & Labels */}
              {xTicks.map((pt, i) => {
                // Keep X ticks strictly within visible boundaries
                if (pt.tx < padLeft || pt.tx > padLeft + plotWidth) return null;
                return (
                  <g key={`xtick-${i}`} className="x-axis-group">
                    <line
                      x1={pt.tx}
                      y1={padTop + plotHeight}
                      x2={pt.tx}
                      y2={padTop + plotHeight + 5}
                      stroke="rgba(255, 255, 255, 0.25)"
                      strokeWidth="1"
                    />
                    <text
                      x={pt.tx}
                      y={padTop + plotHeight + 17}
                      textAnchor="middle"
                      className="axis-label x-axis-label"
                    >
                      {pt.dateFormatted}
                    </text>
                  </g>
                );
              })}

              {/* X-Axis Title */}
              <text
                x={padLeft + plotWidth}
                y={padTop + plotHeight + 33}
                textAnchor="end"
                className="axis-title-label"
              >
                DATE & TIME
              </text>
            </svg>

            {/* Floating Dynamic Tooltip Card */}
            {hoveredPoint && (
              <div
                className="chart-floating-tooltip"
                style={{
                  left: `${tooltipPos.x}px`,
                  top: `${tooltipPos.y}px`,
                }}
              >
                <div className="tooltip-header">
                  <span className="tooltip-date">🗓️ {hoveredPoint.fullDateFormatted}</span>
                </div>
                <div className="tooltip-body">
                  <div className="tooltip-price-group">
                    <span className="tooltip-price">
                      ₹{hoveredPoint.price.toLocaleString('en-IN')}
                    </span>
                    {hoveredPoint.diff !== null && hoveredPoint.diff !== 0 && (
                      <span className={`tooltip-diff ${hoveredPoint.diff > 0 ? 'up' : 'down'}`}>
                        {hoveredPoint.diff > 0 ? '▲ +' : '▼ -'}₹{Math.abs(hoveredPoint.diff).toLocaleString('en-IN')} ({hoveredPoint.diff > 0 ? '+' : ''}{hoveredPoint.diffPct}%)
                      </span>
                    )}
                  </div>
                  <span className={`tooltip-stock ${hoveredPoint.inStock !== false ? 'in-stock' : 'out-of-stock'}`}>
                    {hoveredPoint.inStock !== false ? '✓ In Stock' : '✕ Out of Stock'}
                  </span>
                </div>
                {hoveredPoint.spanCount > 1 && (
                  <div className="tooltip-note">
                    ⏱️ Constant for {hoveredPoint.spanCount} hourly checks
                    {hoveredPoint.durationEndFormatted && hoveredPoint.durationEndFormatted !== hoveredPoint.fullDateFormatted ? ` (until ${hoveredPoint.durationEndFormatted})` : ''}
                  </div>
                )}
                {hoveredPoint.isLatest && (
                  <div className="tooltip-live-tag">
                    ● Current active price
                  </div>
                )}
              </div>
            )}
          </>
        ) : (
          <div className="chart-empty-notice">
            <span>📊 Initial {activePlatform} price logged at ₹{currentPrice.toLocaleString('en-IN')}. Trend line and axes will grow as price checks run.</span>
          </div>
        )}
      </div>

      {/* Alert Mode Banner */}
      <div className={`alert-mode-card ${product.targetPrice != null ? 'limit-active' : 'normal-active'}`}>
        <div className="mode-badge-col">
          <span className={`mode-badge ${product.targetPrice != null ? 'limit' : 'normal'}`}>
            {product.targetPrice != null ? '🎯 MIN LIMIT SET' : '⚡ NORMAL ALERT MODE'}
          </span>
          <span className="mode-summary">
            {product.targetPrice != null
              ? `Alerts when price reaches ₹${Number(product.targetPrice).toLocaleString('en-IN')} or below`
              : 'Alerts automatically whenever price drops below previous price'}
          </span>
        </div>
        {product.targetPrice != null && (
          <button
            type="button"
            className="clear-limit-btn"
            onClick={handleRemoveTargetPrice}
            disabled={savingTarget}
            title="Remove limit and switch to Normal Alert Mode"
          >
            {savingTarget ? (
              <>
                <span className="btn-spinner mini danger" aria-hidden="true"></span>
                <span>Clearing...</span>
              </>
            ) : (
              '✕ Remove Limit'
            )}
          </button>
        )}
      </div>

      {/* Target Price & Smart Alert Configuration */}
      <form className="target-price-form" onSubmit={handleSaveAlertSettings}>
        <div className="target-input-row">
          <label htmlFor={`target-${product.id}`} className="target-label">
            Target Price:
          </label>
          <div className="target-input-wrapper">
            <span className="target-currency-symbol">₹</span>
            <input
              id={`target-${product.id}`}
              type="number"
              className="target-input"
              placeholder="e.g. 65000"
              value={targetInput}
              onChange={(e) => setTargetInput(e.target.value)}
              disabled={savingTarget}
            />
          </div>
          <button type="submit" className="save-target-btn" disabled={savingTarget}>
            {savingTarget ? (
              <>
                <span className="btn-spinner mini" aria-hidden="true"></span>
                <span>Saving...</span>
              </>
            ) : saveSuccess ? (
              '✓ Saved'
            ) : (
              'Set'
            )}
          </button>
          {product.targetPrice != null && (
            <button
              type="button"
              className="cancel-limit-btn"
              onClick={handleRemoveTargetPrice}
              disabled={savingTarget}
              title="Remove limit and switch to normal alert mode"
            >
              {savingTarget ? (
                <>
                  <span className="btn-spinner mini danger" aria-hidden="true"></span>
                  <span>Clearing...</span>
                </>
              ) : (
                '✕ Clear'
              )}
            </button>
          )}
        </div>

        <div className="alert-toggle-row">
          <label className="toggle-label" htmlFor={`anydrop-${product.id}`}>
            <input
              id={`anydrop-${product.id}`}
              type="checkbox"
              className="toggle-checkbox"
              checked={notifyAnyDrop}
              onChange={(e) => setNotifyAnyDrop(e.target.checked)}
              disabled={savingTarget}
            />
            <span className="toggle-text">🔔 Alert on any price drop</span>
          </label>
        </div>

        {product.lastNotifiedPrice && (
          <div className="alert-meta-status">
            <span>🛡️ Anti-spam active · Last notified: ₹{Number(product.lastNotifiedPrice).toLocaleString('en-IN')}</span>
          </div>
        )}

        {error && <span className="target-error-msg">{error}</span>}
      </form>
    </div>
  );
}
