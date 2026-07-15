from flask import Flask, render_template, jsonify, request
import jieba
from collections import Counter
import threading
import time
import random

app = Flask(__name__)

word_counts = Counter()
word_urls = {}
word_images = {}
word_descriptions = {}
lock = threading.Lock()

STOPWORDS = set(['的', '了', '和', '是', '我', '在', '就', '也', '不', '有', '人'])

def process_text(text):
    words = jieba.cut(text)
    with lock:
        for w in words:
            w = w.strip()
            if not w or len(w) <= 1:
                continue
            if w in STOPWORDS:
                continue
            word_counts[w] += 1

sample_texts = [
    "晴天 多云 阴 闪电 暴雨 冰雪",
    "今天 明天 昨天 春 夏 秋 冬",
    "Monday Tuesday Wednesday Thursday Friday Saturday Sunday",
    "白天 夜晚 黄昏 红日 落日"
]
for t in sample_texts:
    process_text(t)

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/wordfreq')
def api_wordfreq():
    top_n = int(request.args.get('n', 50))
    with lock:
        most = word_counts.most_common(top_n)
    data = [{'name': w, 'value': v,
             'url': word_urls.get(w, ''),
             'image': word_images.get(w, ''),
             'description': word_descriptions.get(w, '')}
            for w, v in most]
    return jsonify(data)

@app.route('/api/update', methods=['POST'])
def api_update():
    data = request.get_json(silent=True) or request.form
    text = data.get('text', '')
    if not text:
        return jsonify({'ok': False, 'error': 'no text'}), 400
    process_text(text)
    return jsonify({'ok': True})

@app.route('/api/word/add', methods=['POST'])
def api_word_add():
    data = request.get_json(silent=True) or request.form
    word = (data.get('word') or '').strip()
    value = int(data.get('value', 1))
    if not word:
        return jsonify({'ok': False, 'error': 'no word'}), 400
    with lock:
        word_counts[word] = value
    return jsonify({'ok': True})

@app.route('/api/word/edit', methods=['POST'])
def api_word_edit():
    data = request.get_json(silent=True) or request.form
    old_name = (data.get('old_name') or '').strip()
    new_name = (data.get('new_name') or '').strip()
    new_value = data.get('new_value')
    if not old_name or not new_name:
        return jsonify({'ok': False, 'error': 'missing name'}), 400
    with lock:
        if old_name in word_counts:
            del word_counts[old_name]
        word_counts[new_name] = int(new_value) if new_value is not None else 1
    return jsonify({'ok': True})

@app.route('/api/word/delete', methods=['POST'])
def api_word_delete():
    data = request.get_json(silent=True) or request.form
    word = (data.get('word') or '').strip()
    if not word:
        return jsonify({'ok': False, 'error': 'no word'}), 400
    with lock:
        if word in word_counts:
            del word_counts[word]
        word_urls.pop(word, None)
        word_images.pop(word, None)
        word_descriptions.pop(word, None)
    return jsonify({'ok': True})

@app.route('/api/word/url', methods=['POST'])
def api_word_set_url():
    data = request.get_json(silent=True) or request.form
    word = (data.get('word') or '').strip()
    url = (data.get('url') or '').strip()
    if not word:
        return jsonify({'ok': False, 'error': 'no word'}), 400
    with lock:
        if url:
            word_urls[word] = url
        else:
            word_urls.pop(word, None)
    return jsonify({'ok': True})

@app.route('/api/word/url', methods=['DELETE'])
def api_word_delete_url():
    data = request.get_json(silent=True) or {}
    word = (data.get('word') or '').strip()
    if not word:
        return jsonify({'ok': False, 'error': 'no word'}), 400
    with lock:
        word_urls.pop(word, None)
    return jsonify({'ok': True})

@app.route('/api/word/image', methods=['POST'])
def api_word_set_image():
    data = request.get_json(silent=True) or request.form
    word = (data.get('word') or '').strip()
    image = (data.get('image') or '').strip()
    if not word:
        return jsonify({'ok': False, 'error': 'no word'}), 400
    with lock:
        if image:
            word_images[word] = image
        else:
            word_images.pop(word, None)
    return jsonify({'ok': True})

@app.route('/api/word/description', methods=['POST'])
def api_word_set_description():
    data = request.get_json(silent=True) or request.form
    word = (data.get('word') or '').strip()
    description = (data.get('description') or '').strip()
    if not word:
        return jsonify({'ok': False, 'error': 'no word'}), 400
    with lock:
        if description:
            word_descriptions[word] = description
        else:
            word_descriptions.pop(word, None)
    return jsonify({'ok': True})

def simulated_feeder():
    demo_words = ['可视化','实时','日志','用户','点击','会话','错误','性能','优化','AI','模型']
    while True:
        time.sleep(5 + random.random() * 5)
        sentence = " ".join(random.choices(demo_words, k=random.randint(3,7)))
        process_text(sentence)

if __name__ == '__main__':
    t = threading.Thread(target=simulated_feeder, daemon=True)
    t.start()
    app.run(host='0.0.0.0', port=5000, debug=True)