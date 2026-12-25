'use strict';

(function (global) {
  const { $ } = global.UIKit;

  function renderForecast(fc, rv, etfs, fcV2, updatedAt) {
    if (!fc) return;
    const main = $('etfForecastMain');
    if (main && window.SiteForecast) {
      window.SiteForecast.render(main, { forecast: fc, forecastV2: fcV2, etfs: etfs || [] });
    }
    const payload = {
      forecast: fc,
      forecastV2: fcV2,
      etfs: etfs || [],
      review: rv || null,
      updatedAt,
    };
    const rvBox = $('etfReviewBox');
    if (rvBox && window.EtfReview) window.EtfReview.render(rvBox, payload);
    const diffBox = $('etfDiffBox');
    if (diffBox && window.EtfDiff) window.EtfDiff.render(diffBox, payload);
    const algoBox = $('etfAlgoDoc');
    if (algoBox && window.SiteForecast && window.SiteForecast.renderAlgoDoc) {
      window.SiteForecast.renderAlgoDoc(algoBox, payload);
    }
  }

  global.EtfForecast = { renderForecast };
})(window);
