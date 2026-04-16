/* eslint-disable no-undef */

// ========================================================================================
// 1. Inicialización del Mapa y Variables Globales
// ========================================================================================

// Declaraciones GLOBALES para facilitar la depuración y acceso desde la consola
let map;
let clippedGeoJsonData = {};
let currentClippedLeafletLayers = {};
let currentRectangle = null;
let bufferLayers = {}; // Nuevo objeto para almacenar las capas de buffer

document.addEventListener('DOMContentLoaded', () => {

    map = L.map("map").setView([24.1, -102], 6);

    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);

    const drawnItemsGroup = new L.FeatureGroup().addTo(map);
    const clippedLayersGroup = new L.FeatureGroup().addTo(map);
    const bufferAndIntersectionGroup = new L.FeatureGroup().addTo(map);

    currentRectangle = null;
    clippedGeoJsonData = {};
    currentClippedLeafletLayers = {};
    bufferLayers = {};

    const latMinInput = document.getElementById('latMin');
    const latMaxInput = document.getElementById('latMax');
    const lonMinInput = document.getElementById('lonMin');
    const lonMaxInput = document.getElementById('lonMax');
    const drawRectangleBtn = document.getElementById('drawRectangle');
    const clearMapBtn = document.getElementById('clearMap');
    const saveKmlBtn = document.getElementById('saveKmlBtn');
    const performClipBtn = document.getElementById('performClip');
    const clippedLayersControlDiv = document.getElementById('clippedLayersControl');

    const exportAllGeoJsonBtn = document.getElementById('exportAllGeoJsonBtn');
    const exportAllKmlBtn = document.getElementById('exportAllKmlBtn');

    // --- ¡ACTUALIZADO CON TUS URLS Y WORKSPACE! ---
    const GEOSERVER_WFS_URL_BASE = 'http://localhost:8080/geoserver/proyecto/ows';
    const GEOSERVER_WORKSPACE = 'proyecto';

    const baseLayersConfig = {
        "Aeródromos": {
            wfsTypeName: `${GEOSERVER_WORKSPACE}:aerodromo_4326`,
            data: null,
            color: '#FF0000',
            type: 'point',
            bufferDistance: 500
        },
        "Localidades": {
            wfsTypeName: `${GEOSERVER_WORKSPACE}:localidades_4326`,
            data: null,
            color: '#008000',
            type: 'point',
            bufferDistance: 250
        },
        "Ríos": {
            wfsTypeName: `${GEOSERVER_WORKSPACE}:rios_3_4326`,
            data: null,
            color: '#0000FF',
            type: 'line',
            bufferDistance: 1000
        },
        "Vías Férreas": {
            wfsTypeName: `${GEOSERVER_WORKSPACE}:viaferrea_4326`,
            data: null,
            color: '#A52A2A',
            type: 'line',
            bufferDistance: 100
        },
        "Zonas Geotérmicas": {
            wfsTypeName: `${GEOSERVER_WORKSPACE}:zonasgeotermicasnodisponibles_4326`,
            data: null,
            color: '#FFA500',
            type: 'polygon',
            bufferDistance: 0
        }
    };

    async function loadGeoJsonData() {
        for (const name in baseLayersConfig) {
            const config = baseLayersConfig[name];
            const requestUrl = `${GEOSERVER_WFS_URL_BASE}?service=WFS&version=1.0.0&request=GetFeature&typeName=${config.wfsTypeName}&outputFormat=application/json`;

            try {
                const response = await fetch(requestUrl);
                if (!response.ok) {
                    throw new Error(`HTTP error! status: ${response.status} al cargar ${requestUrl}`);
                }
                config.data = await response.json();
                console.log(`Datos de ${name} cargados con éxito desde GeoServer: ${requestUrl}.`);
                console.log(`Capa ${name} cargó ${config.data.features ? config.data.features.length : 0} features.`);
            } catch (error) {
                console.error(`Error al cargar los datos de ${name} desde GeoServer (${requestUrl}):`, error);
                config.data = null;
            }
        }
        updateControlStates();
        generateClippedLayerControls();
        console.log("Verificación de Turf.js: turf.buffer es", typeof turf !== 'undefined' && typeof turf.buffer === 'function' ? "una función (OK)" : "NO una función (Problema)");
    }

    loadGeoJsonData();


    // ========================================================================================
    // 2. Funciones de Control y Estado
    // ========================================================================================

    function updateControlStates() {
        if (saveKmlBtn) saveKmlBtn.disabled = !currentRectangle;
        if (performClipBtn) performClipBtn.disabled = !currentRectangle;
    }

    function generateClippedLayerControls() {
        if (!clippedLayersControlDiv) {
            console.error("Elemento #clippedLayersControl no encontrado en el DOM.");
            return;
        }
        clippedLayersControlDiv.innerHTML = '';

        const allBaseDataLoaded = Object.values(baseLayersConfig).every(config => config.data !== null);
        const anyClippedLayerExists = Object.values(clippedGeoJsonData).some(data => data && data.features && data.features.length > 0);

        if (!allBaseDataLoaded) {
            const loadingDiv = document.createElement('div');
            loadingDiv.textContent = 'Cargando datos de capas...';
            clippedLayersControlDiv.appendChild(loadingDiv);
        } else if (!anyClippedLayerExists && Object.keys(clippedGeoJsonData).length === 0) { 
            const initialMessageDiv = document.createElement('div');
            initialMessageDiv.textContent = 'Recorta las capas base a tu área de interés.';
            clippedLayersControlDiv.appendChild(initialMessageDiv);
        }
        
        const individualBufferControlsDiv = document.createElement('div');
        individualBufferControlsDiv.id = 'individualBufferControls';
        
        const individualControlsHeader = document.createElement('h3');
        individualControlsHeader.textContent = 'Aplicar Buffer por Capa';
        individualBufferControlsDiv.appendChild(individualControlsHeader);
        clippedLayersControlDiv.appendChild(individualBufferControlsDiv);

        for (const name in baseLayersConfig) {
            const clippedData = clippedGeoJsonData[name];

            const div = document.createElement('div');
            div.style.marginBottom = '15px';
            div.style.padding = '10px';
            div.style.border = '1px solid #ccc';
            div.style.borderRadius = '5px';

            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.id = `clipped-${name.replace(/\s/g, '')}`;
            checkbox.checked = !!(currentClippedLeafletLayers[name] && clippedLayersGroup.hasLayer(currentClippedLeafletLayers[name]));
            checkbox.disabled = !baseLayersConfig[name].data || !clippedData || !clippedData.features || clippedData.features.length === 0;

            checkbox.addEventListener('change', function() {
                if (this.checked) {
                    if (currentClippedLeafletLayers[name]) {
                        clippedLayersGroup.addLayer(currentClippedLeafletLayers[name]);
                    }
                } else {
                    if (currentClippedLeafletLayers[name]) {
                        clippedLayersGroup.removeLayer(currentClippedLeafletLayers[name]);
                    }
                }
            });

            const label = document.createElement('label');
            label.htmlFor = checkbox.id;
            let statusText = '';
            if (baseLayersConfig[name].data === null) {
                statusText = ' (Error de carga)';
            } else if (clippedData && clippedData.features && clippedData.features.length > 0) {
                statusText = ` (Recortado, ${clippedData.features.length} features)`;
            } else if (clippedData === null) {
                statusText = ' (No intersección)';
            } else if (clippedData && clippedData.features && clippedData.features.length === 0) {
                statusText = ' (Sin características dentro del área)';
            }
            label.textContent = `${name}${statusText}`;
            label.style.fontWeight = 'bold';

            div.appendChild(checkbox);
            div.appendChild(label);
            
            // Sección de control de buffer individual (si la capa fue recortada)
            if (clippedData && clippedData.features && clippedData.features.length > 0) {
                const bufferControlsDiv = document.createElement('div');
                bufferControlsDiv.style.marginTop = '10px';

                const bufferLabel = document.createElement('label');
                bufferLabel.textContent = 'Distancia de Buffer (m):';
                bufferLabel.style.marginRight = '5px';

                const bufferInput = document.createElement('input');
                bufferInput.type = 'number';
                bufferInput.id = `buffer-input-${name.replace(/\s/g, '')}`;
                bufferInput.value = baseLayersConfig[name].bufferDistance || 0; // Usar el valor predeterminado
                bufferInput.style.width = '80px';
                bufferInput.min = '0';
                
                const bufferButton = document.createElement('button');
                bufferButton.textContent = 'Aplicar Buffer';
                bufferButton.style.marginLeft = '10px';
                
                // Añadir el listener al botón
                bufferButton.addEventListener('click', () => applyBufferForLayer(name, bufferInput.value));
                
                bufferControlsDiv.appendChild(bufferLabel);
                bufferControlsDiv.appendChild(bufferInput);
                bufferControlsDiv.appendChild(bufferButton);
                
                div.appendChild(bufferControlsDiv);

                // Nuevo: Controles de exportación (visibles después de aplicar buffer)
                const exportControlsDiv = document.createElement('div');
                exportControlsDiv.id = `export-controls-${name.replace(/\s/g, '')}`;
                exportControlsDiv.style.marginTop = '10px';
                exportControlsDiv.style.display = bufferLayers[name] ? 'block' : 'none';
                
                const exportGeoJsonBtn = document.createElement('button');
                exportGeoJsonBtn.textContent = 'Exportar GeoJSON';
                exportGeoJsonBtn.addEventListener('click', () => exportBufferLayer(name, 'geojson'));

                const exportKmlBtn = document.createElement('button');
                exportKmlBtn.textContent = 'Exportar KML';
                exportKmlBtn.style.marginLeft = '10px';
                exportKmlBtn.addEventListener('click', () => exportBufferLayer(name, 'kml'));

                exportControlsDiv.appendChild(exportGeoJsonBtn);
                exportControlsDiv.appendChild(exportKmlBtn);
                
                div.appendChild(exportControlsDiv);
            }
            
            individualBufferControlsDiv.appendChild(div);
        }
        updateControlStates();
    }


    // ========================================================================================
    // 3. Manejo del Rectángulo de Área de Interés
    // ========================================================================================

    if (drawRectangleBtn) {
        drawRectangleBtn.addEventListener('click', () => {
            console.log("Botón 'Dibujar Área' clickeado. Iniciando dibujo de rectángulo.");

            const latMin = parseFloat(latMinInput.value);
            const latMax = parseFloat(latMaxInput.value);
            const lonMin = parseFloat(lonMinInput.value);
            const lonMax = parseFloat(lonMaxInput.value);

            if (isNaN(latMin) || isNaN(latMax) || isNaN(lonMin) || isNaN(lonMax)) {
                alert('Por favor, ingresa valores numéricos válidos para todas las coordenadas.');
                return;
            }
            if (latMin >= latMax) {
                alert('La Latitud Mínima debe ser numéricamente menor que la Latitud Máxima.');
                return;
            }
            if (lonMin >= lonMax) {
                alert('La Longitud Mínima debe ser numéricamente menor que la Longitud Máxima. Por ejemplo, -100 es menor que -99.');
                return;
            }

            clearAllDynamicLayers();

            const bounds = [[latMin, lonMin], [latMax, lonMax]];
            currentRectangle = L.rectangle(bounds, {
                color: '#ff7800',
                weight: 3,
                fillColor: '#ffa500',
                fillOpacity: 0.2
            }).addTo(drawnItemsGroup);

            map.fitBounds(bounds);
            updateControlStates();
        });
    } else {
        console.error("El botón 'drawRectangle' no fue encontrado.");
    }


    if (saveKmlBtn) {
        saveKmlBtn.addEventListener('click', () => {
            if (!currentRectangle) {
                alert('Primero dibuja un área para guardar como KML.');
                return;
            }

            const bounds = currentRectangle.getBounds();
            const northEast = bounds.getNorthEast();
            const southWest = bounds.getSouthWest();

            const coordinates = [
                `${southWest.lng},${southWest.lat},0`,
                `${northEast.lng},${southWest.lat},0`,
                `${northEast.lng},${northEast.lat},0`,
                `${southWest.lng},${northEast.lat},0`,
                `${southWest.lng},${southWest.lat},0`
            ].join(' ');

            const kmlContent = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>Área de Interés</name>
    <description>Área generada desde el geovisualizador.</description>
    <Style id="rectangleStyle">
      <LineStyle>
        <color>ff0000ff</color> <width>3</width>
      </LineStyle>
      <PolyStyle>
        <color>3300a5ff</color> <fill>1</fill>
        <outline>1</outline>
      </PolyStyle>
    </Style>
    <Placemark>
      <name>Área Seleccionada</name>
      <styleUrl>#rectangleStyle</styleUrl>
      <Polygon>
        <outerBoundaryIs>
          <LinearRing>
            <coordinates>
              ${coordinates}
            </coordinates>
          </LinearRing>
        </outerBoundaryIs>
      </Polygon>
    </Placemark>
  </Document>
</kml>`;

            const blob = new Blob([kmlContent], { type: 'application/vnd.google-earth.kml+xml' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'area_interes.kml';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(a.href);

            alert('¡Archivo KML del área de interés generado y descargado con éxito!');
        });
    } else {
        console.error("El botón 'saveKmlBtn' no fue encontrado.");
    }


    if (clearMapBtn) {
        clearMapBtn.addEventListener('click', () => {
            clearAllDynamicLayers();
            if (latMinInput) latMinInput.value = '';
            if (latMaxInput) latMaxInput.value = '';
            if (lonMinInput) lonMinInput.value = '';
            if (lonMaxInput) lonMaxInput.value = '';
            updateControlStates();
            generateClippedLayerControls(); 
        });
    } else {
        console.error("El botón 'clearMapBtn' no fue encontrado.");
    }

    function clearAllDynamicLayers() {
        drawnItemsGroup.clearLayers();
        clippedLayersGroup.clearLayers();
        bufferAndIntersectionGroup.clearLayers();

        currentRectangle = null;
        clippedGeoJsonData = {};
        currentClippedLeafletLayers = {};
        bufferLayers = {};
    }


    // ========================================================================================
    // 4. Funcionalidad de Recorte con Turf.js
    // ========================================================================================

    // Función de ayuda para verificar si la geometría de una característica está vacía o inválida
    function isGeometryEmptyOrInvalid(feature) {
        if (!feature || !feature.geometry || !feature.geometry.coordinates) {
            return true;
        }

        const type = feature.geometry.type;
        const coords = feature.geometry.coordinates;

        switch (type) {
            case 'Point':
                return coords.length === 0 || isNaN(coords[0]) || isNaN(coords[1]);
            case 'MultiPoint':
                return coords.length === 0 || coords.some(point => point.length === 0 || isNaN(point[0]) || isNaN(point[1]));
            case 'LineString':
                return coords.length < 2 || coords.some(point => point.length < 2 || isNaN(point[0]) || isNaN(point[1]));
            case 'MultiLineString':
                return coords.length === 0 || coords.some(line => line.length < 2 || line.some(point => point.length < 2 || isNaN(point[0]) || isNaN(point[1])));
            case 'Polygon':
                return coords.length === 0 || coords[0].length < 4 || coords[0].some(point => point.length < 2 || isNaN(point[0]) || isNaN(point[1]));
            case 'MultiPolygon':
                return coords.length === 0 || coords.some(poly => poly.length === 0 || poly[0].length < 4 || poly[0].some(point => point.length < 2 || isNaN(point[0]) || isNaN(point[1])));
            case 'GeometryCollection':
                return coords.length === 0 || coords.every(geom => isGeometryEmptyOrInvalid({ geometry: geom }));
            default:
                return false;
        }
    }

    // Función de ayuda para recortar una línea con el área de interés.
    // Esto funciona para LineString y MultiLineString, usando un enfoque robusto
    // que es compatible con versiones más antiguas de Turf.js.
    function clipLineFeature(lineFeature, clipArea) {
        const lineGeomType = lineFeature.geometry.type;
        const lineCoords = lineFeature.geometry.coordinates;
        const clippedSegments = [];

        // Función interna para procesar una sola LineString
        function processSingleLine(coords) {
            const singleLineFeature = turf.lineString(coords, lineFeature.properties);

            // Si la línea está completamente dentro del área, la devolvemos completa.
            if (turf.booleanWithin(singleLineFeature, clipArea)) {
                 return [singleLineFeature];
            }

            // Si la línea no intersecta el área y no está dentro, no hay nada que mostrar.
            if (!turf.booleanIntersects(singleLineFeature, clipArea)) {
                 return [];
            }

            // Usar lineIntersect para encontrar los puntos de cruce.
            const intersections = turf.lineIntersect(singleLineFeature, clipArea);

            if (intersections && intersections.features.length > 0) {
                // Si hay intersecciones, dividir la línea en segmentos.
                let lineToSplit = singleLineFeature;
                let segments = [];
                let currentFeatures = [lineToSplit];

                // Dividir la línea iterativamente con cada punto de intersección
                // Esto maneja correctamente el caso de múltiples intersecciones
                // y es compatible con versiones de Turf.js que no aceptan FeatureCollections
                intersections.features.forEach(intersectionPoint => {
                    const newSegments = [];
                    currentFeatures.forEach(currentLine => {
                        const splitResult = turf.lineSplit(currentLine, intersectionPoint);
                        if (splitResult && splitResult.features) {
                            newSegments.push(...splitResult.features);
                        } else {
                            newSegments.push(currentLine);
                        }
                    });
                    currentFeatures = newSegments;
                });
                segments = currentFeatures;

                if (segments.length > 0) {
                    // Filtrar los segmentos para quedarnos con los que están dentro.
                    return segments.filter(segment => {
                        const midpoint = turf.point(turf.center(segment).geometry.coordinates);
                        return turf.booleanPointInPolygon(midpoint, clipArea);
                    });
                }
            }

            return [];
        }

        if (lineGeomType === 'LineString') {
            const results = processSingleLine(lineCoords);
            results.forEach(f => clippedSegments.push(f));
        } else if (lineGeomType === 'MultiLineString') {
            lineCoords.forEach(line => {
                const results = processSingleLine(line);
                results.forEach(f => clippedSegments.push(f));
            });
        }

        if (clippedSegments.length > 0) {
            // Combina los segmentos en una MultiLineString si hay más de uno.
            if (clippedSegments.length > 1) {
                // Para mantener las propiedades originales, las asignamos al resultado.
                const multiLine = turf.multiLineString(clippedSegments.map(s => s.geometry.coordinates));
                multiLine.properties = lineFeature.properties;
                return multiLine;
            } else {
                return clippedSegments[0];
            }
        }

        return null;
    }


    if (performClipBtn) {
        performClipBtn.addEventListener('click', () => {
            if (!currentRectangle) {
                alert('Por favor, primero dibuja un área de interés (rectángulo) para realizar el recorte.');
                return;
            }

            const allDataLoaded = Object.values(baseLayersConfig).every(config => config.data !== null);
            if (!allDataLoaded) {
                alert('Los datos de las capas base aún no se han cargado desde GeoServer. Por favor, espera un momento y vuelve a intentarlo.');
                console.warn('Algunos datos de capas base no están disponibles. Intenta recargar la página si el problema persiste.');
                return;
            }

            clippedLayersGroup.clearLayers();
            bufferAndIntersectionGroup.clearLayers();
            clippedGeoJsonData = {};
            currentClippedLeafletLayers = {};
            bufferLayers = {};

            const clipArea = turf.bboxPolygon(currentRectangle.getBounds().toBBoxString().split(',').map(Number));
            console.log("Área de recorte (bboxPolygon) creada:", clipArea);

            console.log("Realizando recorte con el área seleccionada...");

            for (const name in baseLayersConfig) {
                const layerInfo = baseLayersConfig[name];

                if (layerInfo.data && layerInfo.data.features && layerInfo.data.features.length > 0) {
                    const intersectedFeatures = [];
                    const isLineLayer = layerInfo.type === 'line';

                    layerInfo.data.features.forEach(feature => {
                        if (feature && feature.geometry) {
                            let clipResult = null;

                            try {
                                if (isLineLayer) {
                                    // NUEVO ENFOQUE: Usar la función auxiliar para manejar líneas y MultiLíneas
                                    clipResult = clipLineFeature(feature, clipArea);
                                } else if (feature.geometry.type.includes('Point')) {
                                    if (turf.booleanPointInPolygon(feature, clipArea)) {
                                        clipResult = feature;
                                        clipResult.properties = clipResult.properties || {};
                                    }
                                } else { // Polígonos
                                    clipResult = turf.intersect(feature, clipArea);
                                }
                            } catch (e) {
                                console.warn(`Error Turf.js al intentar recortar característica de ${name} (Tipo: ${feature.geometry.type}):`, e);
                                console.warn(`Feature problemática:`, feature);
                                clipResult = null;
                            }

                            if (clipResult && !isGeometryEmptyOrInvalid(clipResult)) {
                                if (clipResult.type === 'FeatureCollection' && Array.isArray(clipResult.features)) {
                                    clipResult.features.forEach(f => {
                                        if (f && f.geometry && !isGeometryEmptyOrInvalid(f)) {
                                            intersectedFeatures.push(f);
                                        }
                                    });
                                } else if (clipResult.type === 'Feature' && clipResult.geometry) {
                                    intersectedFeatures.push(clipResult);
                                }
                            }
                        }
                    });

                    if (intersectedFeatures.length > 0) {
                        const clippedFeatureCollection = turf.featureCollection(intersectedFeatures);
                        console.log(`INFO: clippedFeatureCollection para ${name} tiene ${clippedFeatureCollection.features.length} features.`);

                        clippedGeoJsonData[name] = clippedFeatureCollection;

                        const clippedLayer = L.geoJSON(clippedFeatureCollection, {
                            style: function(feature) {
                                let defaultStyle = {
                                    color: layerInfo.color,
                                    weight: 3,
                                    opacity: 0.8,
                                    fillColor: layerInfo.color,
                                    fillOpacity: 0.3
                                };

                                if (feature.geometry.type.includes('Point')) {
                                    defaultStyle.weight = 1;
                                    defaultStyle.opacity = 1;
                                    defaultStyle.fillOpacity = 0.8;
                                    defaultStyle.fillColor = layerInfo.color;
                                } else if (feature.geometry.type.includes('LineString')) {
                                    defaultStyle.fill = false;
                                    defaultStyle.fillOpacity = 0;
                                    defaultStyle.fillColor = 'transparent';
                                    defaultStyle.weight = 1;
                                    defaultStyle.opacity = 1;
                                    defaultStyle.lineCap = 'round';
                                    defaultStyle.lineJoin = 'round';
                                } else if (feature.geometry.type.includes('Polygon')) {
                                    defaultStyle.weight = 1;
                                    defaultStyle.fillOpacity = 0.3;
                                }
                                return defaultStyle;
                            },
                            pointToLayer: function (feature, latlng) {
                                if (feature.geometry.type.includes('Point')) {
                                    return L.circleMarker(latlng, {
                                        radius: 6,
                                        fillColor: layerInfo.color,
                                        color: "#000",
                                        weight: 1,
                                        opacity: 1,
                                        fillOpacity: 0.8
                                    });
                                }
                                return null;
                            },
                            onEachFeature: function(feature, layer) {
                                if (feature.properties) {
                                    let popupContent = `<b>${name} (Recortado)</b><br>`;
                                    for (const prop in feature.properties) {
                                        popupContent += `<b>${prop}:</b> ${feature.properties[prop]}<br>`;
                                    }
                                    popupContent += `<b>Tipo Geometría Resultante:</b> ${feature.geometry.type}<br>`;
                                    layer.bindPopup(popupContent);
                                }
                            }
                        }).addTo(clippedLayersGroup);

                        currentClippedLeafletLayers[name] = clippedLayer;
                    } else {
                        console.log(`No hay intersección para la capa "${name}" con el área seleccionada.`);
                        clippedGeoJsonData[name] = null;
                    }
                } else {
                    console.warn(`Los datos para la capa "${name}" no están disponibles, están vacíos o son inválidos. Saltando recorte para esta capa.`);
                    clippedGeoJsonData[name] = null;
                }
            }
            generateClippedLayerControls();
            alert('Recorte de capas completado. Las capas recortadas están visibles en el mapa. Ahora puedes calcular buffers.');
            updateControlStates();
        });
    } else {
        console.error("El botón 'performClip' no fue encontrado.");
    }
    
    // ========================================================================================
    // 5. Funcionalidad de Buffer y Exportación INDIVIDUAL
    // ========================================================================================
    
    function showExportControls(name, show) {
        const exportControlsDiv = document.getElementById(`export-controls-${name.replace(/\s/g, '')}`);
        if (exportControlsDiv) {
            exportControlsDiv.style.display = show ? 'block' : 'none';
        }
    }

    function exportBufferLayer(name, format) {
        const layer = bufferLayers[name];
        if (!layer) {
            alert(`No hay un buffer creado para la capa "${name}" para exportar.`);
            return;
        }

        const geojsonData = layer.toGeoJSON();
        let fileContent;
        let fileName;
        let mimeType;
        let featuresToExport = [];
        
        if (geojsonData.type === 'FeatureCollection' && Array.isArray(geojsonData.features)) {
            featuresToExport = geojsonData.features;
        } else if (geojsonData.type === 'Feature') {
            featuresToExport = [geojsonData];
        } else {
            alert('No se puede exportar esta geometría. Formato de GeoJSON no soportado o inválido.');
            return;
        }

        if (format === 'geojson') {
            fileContent = JSON.stringify(turf.featureCollection(featuresToExport), null, 2);
            fileName = `buffer_${name.replace(/\s/g, '_')}.geojson`;
            mimeType = 'application/json';
        } else if (format === 'kml') {
            let placemarks = '';

            featuresToExport.forEach(feature => {
                const geometry = feature.geometry;
                if (!geometry || !geometry.coordinates || !geometry.type.includes('Polygon')) {
                    console.warn('Geometría inválida o no compatible con KML (solo Polígono/MultiPolígono). Saltando feature.');
                    return;
                }

                // NUEVA LÓGICA: Manejar MultiPolygon y Polygon
                const polygons = geometry.type === 'MultiPolygon' ? geometry.coordinates : [geometry.coordinates];

                polygons.forEach(polygonCoordinates => {
                    const coordinatesString = polygonCoordinates[0].map(c => `${c[0]},${c[1]},0`).join(' ');
                    placemarks += `
    <Placemark>
      <name>Buffer ${name}</name>
      <Polygon>
        <extrude>1</extrude>
        <altitudeMode>relativeToGround</altitudeMode>
        <outerBoundaryIs>
          <LinearRing>
            <coordinates>
              ${coordinatesString}
            </coordinates>
          </LinearRing>
        </outerBoundaryIs>
      </Polygon>
    </Placemark>`;
                });
            });

            if (placemarks.trim().length === 0) {
                alert('No se encontraron polígonos válidos para exportar a KML.');
                return;
            }

            fileContent = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>Buffer ${name}</name>
    <description>Buffer de la capa ${name}</description>
    ${placemarks}
  </Document>
</kml>`;
            fileName = `buffer_${name.replace(/\s/g, '_')}.kml`;
            mimeType = 'application/vnd.google-earth.kml+xml';
        } else {
            console.error('Formato de exportación no válido.');
            return;
        }

        const blob = new Blob([fileContent], { type: mimeType });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(a.href);
        alert(`¡Archivo ${fileName} generado y descargado con éxito!`);
    }

    function applyBufferForLayer(name, bufferDistanceInput) {
        
        const bufferDistance = parseFloat(bufferDistanceInput);
        
        if (isNaN(bufferDistance) || bufferDistance < 0) {
            alert(`Por favor, ingresa una distancia de buffer válida y no negativa para la capa "${name}".`);
            return;
        }
        
        // Limpiar buffer anterior de esta capa si existe y ocultar controles de exportación
        if (bufferLayers[name]) {
            bufferAndIntersectionGroup.removeLayer(bufferLayers[name]);
            delete bufferLayers[name];
            showExportControls(name, false);
        }
        
        // Si la distancia es 0, no hacer nada y salir
        if (bufferDistance === 0) {
            console.log(`Distancia de buffer 0 para la capa "${name}". No se aplicará buffer.`);
            return;
        }

        const clippedFeatureCollection = clippedGeoJsonData[name];

        if (clippedFeatureCollection && clippedFeatureCollection.features && clippedFeatureCollection.features.length > 0) {
            const bufferedFeatures = [];

            console.log(`DEBUG: Capa "${name}" tiene ${clippedFeatureCollection.features.length} características para buferizar.`);
            console.log(`Calculando buffer de ${bufferDistance} metros para la capa recortada "${name}"...`);

            clippedFeatureCollection.features.forEach(feature => {
                if (feature && feature.geometry && !isGeometryEmptyOrInvalid(feature)) {
                    try {
                        const buffered = turf.buffer(feature, bufferDistance, { units: 'meters' });
                        if (buffered && buffered.geometry && !isGeometryEmptyOrInvalid(buffered)) {
                            bufferedFeatures.push(buffered);
                        }
                    } catch (e) {
                        console.error(`ERROR: Fallo crítico al buferizar una característica en la capa recortada "${name}":`, e);
                    }
                }
            });

            console.log(`DEBUG: Se crearon ${bufferedFeatures.length} buffers (individuales) para la capa "${name}".`);

            if (bufferedFeatures.length > 0) {
                let finalResult = null;
                const bufferedFeatureCollection = turf.featureCollection(bufferedFeatures);

                try {
                    console.log(`INFO: Intentando disolver los ${bufferedFeatures.length} polígonos de buffer para la capa "${name}".`);
                    const dissolved = turf.dissolve(bufferedFeatureCollection);

                    if (dissolved && dissolved.geometry && dissolved.geometry.coordinates.length > 0) {
                        finalResult = dissolved;
                        console.log(`INFO: Disolución exitosa para la capa "${name}".`);
                    } else {
                        console.warn(`WARN: La disolución para la capa "${name}" falló o devolvió una geometría inválida. Intentando unión manual...`);
                    }
                } catch (dissolveError) {
                    console.error(`ERROR: Fallo crítico de turf.dissolve para la capa "${name}". Intentando unión manual. Error:`, dissolveError);
                }

                if (!finalResult && bufferedFeatures.length > 1) {
                    console.log(`INFO: Cayendo a unión manual para ${bufferedFeatures.length} polígonos para la capa "${name}".`);
                    let mergedPolygon = bufferedFeatures[0];
                    for (let i = 1; i < bufferedFeatures.length; i++) {
                        try {
                            const nextPolygon = bufferedFeatures[i];
                            if(mergedPolygon && nextPolygon && !isGeometryEmptyOrInvalid(mergedPolygon) && !isGeometryEmptyOrInvalid(nextPolygon)) {
                                 const newResult = turf.union(mergedPolygon, nextPolygon);
                                if (newResult && !isGeometryEmptyOrInvalid(newResult)) {
                                    mergedPolygon = newResult;
                                }
                            }
                        } catch (unionError) {
                            console.warn(`WARN: Fallo de unión manual en el polígono #${i} de la capa "${name}". Continuando con el siguiente. Error:`, unionError);
                        }
                    }
                    if (mergedPolygon && !isGeometryEmptyOrInvalid(mergedPolygon)) {
                        finalResult = mergedPolygon;
                        console.log(`INFO: Unión manual completa y exitosa para la capa "${name}".`);
                    } else {
                        console.warn(`WARN: La unión manual de la capa "${name}" falló. Se mostrarán los buffers individuales.`);
                    }
                }

                if (!finalResult) {
                    console.warn(`WARN: Ningún método de unión funcionó para la capa "${name}". Se mostrarán los buffers individuales.`);
                    finalResult = bufferedFeatureCollection;
                }

                if (finalResult && (finalResult.geometry || (finalResult.type === 'FeatureCollection' && finalResult.features.length > 0))) {
                    const bufferLayer = L.geoJSON(finalResult, {
                        style: {
                            color: baseLayersConfig[name].color,
                            weight: 2,
                            opacity: 0.5,
                            fillColor: baseLayersConfig[name].color,
                            fillOpacity: 0.2
                        },
                        onEachFeature: function(f, l) {
                            l.bindPopup(`Buffer: ${name}<br>${bufferDistance}m<br>Tipo Geometría: ${f.geometry.type}`);
                        }
                    }).addTo(bufferAndIntersectionGroup);
                    
                    bufferLayers[name] = bufferLayer;
                    showExportControls(name, true); // Mostrar los botones de exportación
                    
                } else {
                    console.warn(`El resultado final del buffer para la capa "${name}" está vacío o es inválido.`);
                }
            } else {
                console.log(`No se generaron buffers válidos para la capa recortada "${name}".`);
            }
        } else {
            console.log(`La capa recortada "${name}" no tiene datos válidos para aplicar el buffer.`);
        }
    }

    // ========================================================================================
    // 6. Funcionalidad de Exportación TOTAL
    // ========================================================================================
    
    function exportAllLayers(format) {
        
        let allFeatures = [];
        let numFeatures = 0;

        // 1. Añadir el rectángulo de interés si existe
        if (currentRectangle) {
            const bounds = currentRectangle.getBounds();
            const bbox = [bounds.getSouthWest().lng, bounds.getSouthWest().lat, bounds.getNorthEast().lng, bounds.getNorthEast().lat];
            const rectangleFeature = turf.bboxPolygon(bbox, { properties: { nombre: 'Area de Interes' } });
            allFeatures.push(rectangleFeature);
        }

        // 2. Añadir las capas recortadas activas
        for (const name in currentClippedLeafletLayers) {
            const layer = currentClippedLeafletLayers[name];
            if (clippedLayersGroup.hasLayer(layer)) {
                layer.toGeoJSON().features.forEach(f => {
                    f.properties = f.properties || {};
                    f.properties.capa = `Recortada: ${name}`;
                    allFeatures.push(f);
                });
            }
        }
        
        // 3. Añadir las capas de buffer activas
        for (const name in bufferLayers) {
            const layer = bufferLayers[name];
            if (bufferAndIntersectionGroup.hasLayer(layer)) {
                const geojson = layer.toGeoJSON();
                let featuresToAdd = [];
                
                if (geojson.type === 'FeatureCollection' && Array.isArray(geojson.features)) {
                    featuresToAdd = geojson.features;
                } else if (geojson.type === 'Feature') {
                    featuresToAdd = [geojson];
                }
                
                featuresToAdd.forEach(f => {
                     f.properties = f.properties || {};
                     f.properties.capa = `Buffer: ${name}`;
                     allFeatures.push(f);
                });
            }
        }
        
        numFeatures = allFeatures.length;
        if (numFeatures === 0) {
            alert('No hay capas activas para exportar. Por favor, dibuja un área, recorta capas o calcula buffers primero.');
            return;
        }

        const combinedGeoJSON = turf.featureCollection(allFeatures);
        let fileContent;
        let fileName;
        let mimeType;

        if (format === 'geojson') {
            fileContent = JSON.stringify(combinedGeoJSON, null, 2);
            fileName = 'geovisualizador_export.geojson';
            mimeType = 'application/json';
        } else if (format === 'kml') {
            let placemarks = '';

            combinedGeoJSON.features.forEach(feature => {
                const geometry = feature.geometry;
                const properties = feature.properties || {};
                const name = properties.capa || 'Elemento Exportado';
                
                if (!geometry || !geometry.coordinates || (!geometry.type.includes('Polygon') && !geometry.type.includes('Point') && !geometry.type.includes('LineString'))) {
                    console.warn(`Geometría inválida o no compatible para KML (${geometry.type}). Saltando feature.`);
                    return;
                }
                
                // NUEVA LÓGICA: Manejar MultiPolygon y Polygon en la exportación total
                const geometriesToExport = [];
                if (geometry.type === 'MultiPolygon') {
                    geometry.coordinates.forEach(polyCoords => {
                        geometriesToExport.push({ type: 'Polygon', coordinates: polyCoords });
                    });
                } else if (geometry.type === 'MultiLineString') {
                     geometry.coordinates.forEach(lineCoords => {
                         geometriesToExport.push({ type: 'LineString', coordinates: lineCoords });
                     });
                } else if (geometry.type === 'MultiPoint') {
                    geometry.coordinates.forEach(pointCoords => {
                        geometriesToExport.push({ type: 'Point', coordinates: pointCoords });
                    });
                } else {
                    geometriesToExport.push(geometry);
                }

                geometriesToExport.forEach(geom => {
                    let coordinatesString = '';
                    let geometryTag = '';

                    if (geom.type === 'Polygon') {
                        coordinatesString = geom.coordinates[0].map(c => `${c[0]},${c[1]},0`).join(' ');
                        geometryTag = `
            <Polygon>
              <outerBoundaryIs>
                <LinearRing>
                  <coordinates>${coordinatesString}</coordinates>
                </LinearRing>
              </outerBoundaryIs>
            </Polygon>`;
                    } else if (geom.type === 'LineString') {
                        coordinatesString = geom.coordinates.map(c => `${c[0]},${c[1]},0`).join(' ');
                        geometryTag = `
            <LineString>
              <coordinates>${coordinatesString}</coordinates>
            </LineString>`;
                    } else if (geom.type === 'Point') {
                        coordinatesString = `${geom.coordinates[0]},${geom.coordinates[1]},0`;
                        geometryTag = `
            <Point>
              <coordinates>${coordinatesString}</coordinates>
            </Point>`;
                    } else {
                         return; // Saltar geometrías no soportadas por esta lógica
                    }
                    
                    placemarks += `
        <Placemark>
          <name>${name}</name>
          <description>Exportado desde el geovisualizador.</description>
          ${geometryTag}
        </Placemark>`;
                });
            });
            
            if (placemarks.length === 0) {
                 alert('No se encontraron características válidas (Polígonos, Puntos, Líneas) para exportar a KML.');
                 return;
            }

            fileContent = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>Exportación Total</name>
    <description>Exportación de todas las capas activas del geovisualizador.</description>
    ${placemarks}
  </Document>
</kml>`;
            fileName = 'geovisualizador_export.kml';
            mimeType = 'application/vnd.google-earth.kml+xml';
        } else {
            console.error('Formato de exportación no válido.');
            return;
        }

        const blob = new Blob([fileContent], { type: mimeType });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(a.href);
        alert(`¡Archivo "${fileName}" (${numFeatures} elementos) generado y descargado con éxito!`);
    }

    if (exportAllGeoJsonBtn) {
        exportAllGeoJsonBtn.addEventListener('click', () => exportAllLayers('geojson'));
    }
    
    if (exportAllKmlBtn) {
        exportAllKmlBtn.addEventListener('click', () => exportAllLayers('kml'));
    }
});