import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import PriceHistoryChart from '../components/PriceHistoryChart';

describe('PriceHistoryChart - Interactive Detailed Graph', () => {
  const mockProduct = {
    id: 101,
    title: 'Wild Stone Edge Eau de Parfum - 100 ml',
    targetPrice: 300,
    notifyOnAnyDrop: true,
    sources: [
      {
        id: 1,
        platform: 'FLIPKART',
        currentPrice: 299,
        originalPrice: 299,
        url: 'https://www.flipkart.com/p/1',
      },
      {
        id: 2,
        platform: 'AMAZON',
        currentPrice: 316,
        originalPrice: 299,
        url: 'https://www.amazon.in/dp/B1',
      },
    ],
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders X-axis date/time and Y-axis price ticks and titles', async () => {
    const mockHistory = [
      { id: 1, price: 299, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-14T08:00:00Z' },
      { id: 2, price: 349, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-14T14:30:00Z' },
      { id: 3, price: 299, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-15T10:00:00Z' },
    ];

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => mockHistory,
    });

    render(
      <PriceHistoryChart
        token="test-token"
        product={mockProduct}
        onTargetPriceUpdated={vi.fn()}
      />
    );

    // Verify axis titles
    await waitFor(() => {
      expect(screen.getByText('PRICE (₹)')).toBeInTheDocument();
      expect(screen.getByText('DATE & TIME')).toBeInTheDocument();
    });

    // Verify Y-axis price labels rendered
    expect(screen.getAllByText(/₹299/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/₹349/i).length).toBeGreaterThan(0);

    // Verify stats
    expect(screen.getByText(/All-Time Low/i)).toBeInTheDocument();
    expect(screen.getByText(/All-Time High/i)).toBeInTheDocument();
  });

  it('consolidates consecutive identical price checks into transition dots (e.g. 5am to 2pm @200, 2pm to 12pm @300 -> 5am and 2pm dots)', async () => {
    // 5am to 2pm at ₹200 (10 hourly checks)
    // 2pm to 12pm at ₹300 (10 hourly checks)
    const mockHistory = [
      { id: 1, price: 200, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-02T05:00:00Z' },
      { id: 2, price: 200, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-02T06:00:00Z' },
      { id: 3, price: 200, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-02T07:00:00Z' },
      { id: 4, price: 200, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-02T08:00:00Z' },
      { id: 5, price: 200, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-02T09:00:00Z' },
      { id: 6, price: 200, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-02T10:00:00Z' },
      { id: 7, price: 200, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-02T11:00:00Z' },
      { id: 8, price: 200, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-02T12:00:00Z' },
      { id: 9, price: 200, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-02T13:00:00Z' },
      // Price changes to 300 at 2pm
      { id: 10, price: 300, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-02T14:00:00Z' },
      { id: 11, price: 300, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-02T15:00:00Z' },
      { id: 12, price: 300, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-02T16:00:00Z' },
      { id: 13, price: 300, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-02T17:00:00Z' },
      { id: 14, price: 300, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-02T18:00:00Z' },
      { id: 15, price: 300, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-02T19:00:00Z' },
      { id: 16, price: 300, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-02T20:00:00Z' },
      { id: 17, price: 300, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-02T21:00:00Z' },
      { id: 18, price: 300, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-02T22:00:00Z' },
      { id: 19, price: 300, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-02T23:00:00Z' },
      { id: 20, price: 300, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-03T00:00:00Z' },
    ];

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => mockHistory,
    });

    const { container } = render(
      <PriceHistoryChart
        token="test-token"
        product={mockProduct}
        onTargetPriceUpdated={vi.fn()}
      />
    );

    await waitFor(() => {
      // Instead of 20 redundant dots, only 5am (start @200), 2pm (change to 300), and latest endpoint are kept
      const points = container.querySelectorAll('.chart-point');
      expect(points.length).toBeLessThanOrEqual(3);
      expect(points.length).toBeGreaterThanOrEqual(2);
    });
  });

  it('supports interactive zoom in, zoom out, and reset zoom', async () => {
    const mockHistory = [
      { id: 1, price: 299, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-14T08:00:00Z' },
      { id: 2, price: 320, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-15T10:00:00Z' },
    ];

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => mockHistory,
    });

    render(
      <PriceHistoryChart
        token="test-token"
        product={mockProduct}
        onTargetPriceUpdated={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('100%')).toBeInTheDocument();
    });

    const zoomInBtn = screen.getByTitle('Zoom in');
    fireEvent.click(zoomInBtn);

    // Zoom increases
    await waitFor(() => {
      expect(screen.getByText('130%')).toBeInTheDocument();
      expect(screen.getByTitle('Reset zoom & position')).toBeInTheDocument();
    });

    // Reset zoom restores 100%
    const resetBtn = screen.getByTitle('Reset zoom & position');
    fireEvent.click(resetBtn);

    expect(screen.getByText('100%')).toBeInTheDocument();
  });

  it('handles mouse pan drag interactions across the chart canvas', async () => {
    const mockHistory = [
      { id: 1, price: 299, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-14T08:00:00Z' },
      { id: 2, price: 320, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-15T10:00:00Z' },
    ];

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => mockHistory,
    });

    const { container } = render(
      <PriceHistoryChart
        token="test-token"
        product={mockProduct}
        onTargetPriceUpdated={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(container.querySelector('.chart-wrapper')).toBeInTheDocument();
    });

    const wrapper = container.querySelector('.chart-wrapper');

    // Zoom in first to enable panning
    const zoomInBtn = screen.getByTitle('Zoom in');
    fireEvent.click(zoomInBtn);

    // Drag canvas
    fireEvent.mouseDown(wrapper, { button: 0, clientX: 200, clientY: 100 });
    expect(wrapper).toHaveClass('grabbing');

    fireEvent.mouseMove(wrapper, { clientX: 150, clientY: 90 });
    fireEvent.mouseUp(wrapper);

    expect(wrapper).not.toHaveClass('grabbing');
  });

  it('ignores normal mouse wheel scroll so popup can scroll, but zooms on 2-finger pinch gesture (ctrlKey)', async () => {
    const mockHistory = [
      { id: 1, price: 299, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-14T08:00:00Z' },
      { id: 2, price: 320, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-15T10:00:00Z' },
    ];

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => mockHistory,
    });

    const { container } = render(
      <PriceHistoryChart
        token="test-token"
        product={mockProduct}
        onTargetPriceUpdated={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('100%')).toBeInTheDocument();
    });

    const wrapper = container.querySelector('.chart-wrapper');

    // Normal wheel scroll (ctrlKey = false): must NOT zoom
    fireEvent.wheel(wrapper, { deltaY: 100, ctrlKey: false });
    expect(screen.getByText('100%')).toBeInTheDocument();

    // 2-finger pinch gesture on trackpad (ctrlKey = true): zooms
    fireEvent.wheel(wrapper, { deltaY: -50, ctrlKey: true });
    await waitFor(() => {
      expect(screen.getByText('175%')).toBeInTheDocument();
    });

    // 2-finger native trackpad gesture (macOS gesturechange with scale)
    const gestureEvent = new Event('gesturechange', { bubbles: true });
    gestureEvent.scale = 1.35;
    wrapper.dispatchEvent(gestureEvent);
    await waitFor(() => {
      expect(screen.getByText('135%')).toBeInTheDocument();
    });
  });

  it('zooms Y-axis price scale synchronously with X-axis and dynamically recalculates price labels', async () => {
    const mockHistory = [
      { id: 1, price: 100, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-14T08:00:00Z' },
      { id: 2, price: 500, inStock: true, platform: 'FLIPKART', recordedAt: '2026-11-15T10:00:00Z' },
    ];

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => mockHistory,
    });

    const { container } = render(
      <PriceHistoryChart
        token="test-token"
        product={mockProduct}
        onTargetPriceUpdated={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('100%')).toBeInTheDocument();
    });

    // Capture initial Y-axis labels at 100% zoom
    const initialYLabels = Array.from(container.querySelectorAll('.y-axis-label')).map(
      (el) => el.textContent.trim()
    );
    expect(initialYLabels.length).toBe(5);

    // Zoom in via [+] button
    const zoomInBtn = screen.getByTitle('Zoom in');
    fireEvent.click(zoomInBtn);

    await waitFor(() => {
      expect(screen.getByText('130%')).toBeInTheDocument();
    });

    // Capture zoomed Y-axis labels
    const zoomedYLabels = Array.from(container.querySelectorAll('.y-axis-label')).map(
      (el) => el.textContent.trim()
    );

    // Dynamic Y-axis recalculation confirms Y-axis scale zoomed in
    expect(zoomedYLabels).not.toEqual(initialYLabels);

    // Reset zoom restores original Y labels
    const resetBtn = screen.getByTitle('Reset zoom & position');
    fireEvent.click(resetBtn);

    await waitFor(() => {
      expect(screen.getByText('100%')).toBeInTheDocument();
    });

    const resetYLabels = Array.from(container.querySelectorAll('.y-axis-label')).map(
      (el) => el.textContent.trim()
    );
    expect(resetYLabels).toEqual(initialYLabels);
  });
});

